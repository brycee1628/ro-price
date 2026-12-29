(() => {
  const OLD_STORE_KEY = 'ro-prere-prices-v1';
  const CACHE_KEY = 'ro-prere-shared-cache-v2';
  const FAV_KEY = 'ro-prere-favs-v1';
  const CATEGORIES = ['卡片', 'MVP卡片', '武器', '防具', '頭飾', '飾品', '消耗品', '材料', '其他'];
  const $ = (id) => document.getElementById(id);

  const builtin = window.RO_ITEMS.map(([cat, id, name, en]) => ({ id: String(id), cat, name, en, custom: false }));
  const ZH_NAMES = window.RO_ZH_NAMES && typeof window.RO_ZH_NAMES === 'object' ? window.RO_ZH_NAMES : {};
  const zhName = (item) => ZH_NAMES[item.id] || item.name;
  let stallsMap = window.RO_STALLS && typeof window.RO_STALLS === 'object' ? window.RO_STALLS : {};
  let marketMeta = null;
  const TOWN_ZH = {
    Prontera: '普隆德拉', Morocc: '夢羅克', Payon: '斐揚', Geffen: '吉芬', Izlude: '伊斯魯得',
    Alberta: '艾爾貝塔', 'Al De Baran': '朱諾', Aldebaran: '朱諾', Comodo: '克魔島',
    Rachel: '薑餅城', Lighthalzen: '里希塔樂鎮', Yuno: '朱諾',
    prt_in: '普隆德拉室內', morocc_in: '夢羅克室內', moc_ruins: '夢羅克遺跡',
    pay_fild09: '斐揚原野', prt_fild05: '普隆德拉南門', in_sphinx4: '斯芬克斯',
  };
  const openStalls = new Set();
  builtin.sort((a, b) => {
    const c = CATEGORIES.indexOf(a.cat) - CATEGORIES.indexOf(b.cat);
    if (c) return c;
    return a.cat === '武器' || a.cat === '防具' ? Number(a.id) - Number(b.id) : 0;
  });

  firebase.initializeApp({
    apiKey: 'AIzaSyBrDXAdnt4vFEZgbaXL_CVsEk0ZfTk0lQw',
    authDomain: 'ro-price-brycee1628.firebaseapp.com',
    projectId: 'ro-price-brycee1628',
    storageBucket: 'ro-price-brycee1628.firebasestorage.app',
    messagingSenderId: '985276490353',
    appId: '1:985276490353:web:2caccba6ea83e97534b1d0',
  });
  const db = firebase.firestore();
  db.enablePersistence({ synchronizeTabs: true }).catch(() => {});

  let favs = loadFavs();
  let state = loadCache();
  const view = { q: '', cat: '全部', status: 'all', sort: 'default' };
  const remote = { entries: null, custom: null, stalls: null, meta: null };

  function loadFavs() {
    try {
      const raw = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
      if (Array.isArray(raw)) return new Set(raw.map(String));
    } catch {}
    try {
      const old = JSON.parse(localStorage.getItem(OLD_STORE_KEY) || '{}');
      const ids = Object.entries(old.entries || {}).filter(([, e]) => e && e.fav).map(([id]) => String(id));
      return new Set(ids);
    } catch {
      return new Set();
    }
  }

  function saveFavs() {
    localStorage.setItem(FAV_KEY, JSON.stringify([...favs]));
  }

  function loadCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || localStorage.getItem(OLD_STORE_KEY) || '{}');
      const next = normalizeState(raw);
      if (raw.stalls && typeof raw.stalls === 'object') stallsMap = raw.stalls;
      if (raw.meta && typeof raw.meta === 'object') marketMeta = raw.meta;
      return next;
    } catch {
      return { entries: {}, custom: [] };
    }
  }

  function saveCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        entries: sharedEntries(),
        custom: state.custom,
        stalls: stallsMap,
        meta: marketMeta,
      }));
    } catch {}
  }

  function normalizeState(raw) {
    const custom = Array.isArray(raw.custom) ? raw.custom.filter((c) => c && c.id && c.name) : [];
    const entries = {};
    for (const [id, e] of Object.entries(raw.entries && typeof raw.entries === 'object' ? raw.entries : {})) {
      const next = {};
      if (typeof e?.price === 'number') next.price = e.price;
      if (e?.note) next.note = String(e.note);
      if (e?.updated) next.updated = e.updated;
      if (favs.has(String(id))) next.fav = true;
      if (next.price != null || next.note || next.fav) entries[id] = next;
    }
    for (const id of favs) {
      entries[id] = { ...(entries[id] || {}), fav: true };
    }
    return { entries, custom };
  }

  function sharedEntries() {
    const out = {};
    for (const [id, e] of Object.entries(state.entries)) {
      const next = {};
      if (typeof e.price === 'number') next.price = e.price;
      if (e.note) next.note = e.note;
      if (e.updated) next.updated = e.updated;
      if (next.price != null || next.note) out[id] = next;
    }
    return out;
  }

  function setSync(text, kind = '') {
    const el = $('syncStatus');
    el.textContent = text;
    el.className = `sync${kind ? ` ${kind}` : ''}`;
  }

  const allItems = () => [...builtin, ...state.custom.map((c) => ({ ...c, name: zhName(c), custom: true }))];
  const entry = (id) => state.entries[id] || {};
  const hasPrice = (id) => typeof entry(id).price === 'number';
  const stallsOf = (id) => Array.isArray(stallsMap[id]) ? stallsMap[id] : [];

  function townName(stall) {
    return TOWN_ZH[stall.t] || TOWN_ZH[stall.m] || stall.t || stall.m || '未知地圖';
  }

  function stallSpot(stall) {
    return `${townName(stall)} ${stall.x}, ${stall.y}`;
  }

  function stallSummary(id) {
    const list = stallsOf(id);
    if (!list.length) return '';
    const best = list[0];
    const more = list.length > 1 ? ` · ${list.length}攤` : '';
    return `${stallSpot(best)}${more}`;
  }

  function stallsHTML(id) {
    const list = stallsOf(id);
    if (!list.length || !openStalls.has(id)) return '';
    const rows = list.map((s, i) => `<tr class="${i === 0 ? 'low' : ''}">
      <td>${esc(stallSpot(s))}</td>
      <td>${esc(s.s || '')}</td>
      <td class="num">${fmt(s.p)}</td>
      <td class="num">${[s.r ? `+${s.r}` : '', s.c ? '插卡' : '', s.n > 1 ? `x${fmt(s.n)}` : ''].filter(Boolean).join(' ')}</td>
    </tr>`).join('');
    return `<div class="stalls"><table>
      <thead><tr><th>座標</th><th>賣家</th><th class="num">價格</th><th class="num">狀態</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  }

  function applyFavs() {
    for (const id of Object.keys(state.entries)) {
      if (favs.has(id)) state.entries[id].fav = true;
      else delete state.entries[id].fav;
      if (state.entries[id].price == null && !state.entries[id].note && !state.entries[id].fav) {
        delete state.entries[id];
      }
    }
    for (const id of favs) state.entries[id] = { ...(state.entries[id] || {}), fav: true };
  }

  function applyRemote() {
    if (!remote.entries || !remote.custom) return;
    state.custom = remote.custom;
    state.entries = {};
    for (const [id, e] of Object.entries(remote.entries)) {
      state.entries[id] = { ...e };
    }
    applyFavs();
    saveCache();
    render();
    const stamp = marketMeta?.updated ? fmtDate(marketMeta.updated) : '';
    setSync(stamp ? `已載入市場資料 · ${stamp} 更新 · 僅供查看` : '已載入市場資料 · 僅供查看', 'ok');
  }

  function startSync() {
    db.collection('entries').onSnapshot((snap) => {
      const entries = {};
      snap.forEach((doc) => {
        const e = doc.data() || {};
        const next = {};
        if (typeof e.price === 'number') next.price = e.price;
        if (e.note) next.note = String(e.note);
        if (e.updated) next.updated = e.updated;
        if (next.price != null || next.note) entries[doc.id] = next;
      });
      remote.entries = entries;
      applyRemote();
    }, (err) => {
      console.error(err);
      setSync('無法連線市場資料，目前顯示本機快取', 'err');
    });

    db.collection('custom').onSnapshot((snap) => {
      remote.custom = snap.docs.map((doc) => {
        const c = doc.data() || {};
        return { id: doc.id, name: c.name || '', en: c.en || '', cat: c.cat || '其他' };
      });
      applyRemote();
    }, (err) => {
      console.error(err);
      setSync('無法連線市場資料，目前顯示本機快取', 'err');
    });

    db.collection('stalls').onSnapshot((snap) => {
      if (snap.empty) return;
      const next = {};
      snap.forEach((doc) => {
        const list = doc.data()?.list;
        if (Array.isArray(list) && list.length) next[doc.id] = list;
      });
      stallsMap = next;
      remote.stalls = next;
      saveCache();
      render();
    }, (err) => {
      console.error(err);
    });

    db.collection('meta').doc('market').onSnapshot((doc) => {
      marketMeta = doc.exists ? doc.data() : marketMeta;
      remote.meta = marketMeta;
      saveCache();
      if (remote.entries && remote.custom) applyRemote();
    }, (err) => {
      console.error(err);
    });
  }

  const fmt = (n) => n.toLocaleString('en-US');

  function shortPrice(n) {
    const trim = (v) => String(Math.round(v * 100) / 100);
    if (n >= 1e8) return `${trim(n / 1e8)} 億`;
    if (n >= 1e4) return `${trim(n / 1e4)} 萬`;
    return '';
  }

  function fmtDate(t) {
    if (!t) return '';
    const d = new Date(t);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function matches(item, ignoreCat = false) {
    if (!ignoreCat && view.cat !== '全部' && item.cat !== view.cat) return false;
    const e = entry(item.id);
    if (view.status === 'priced' && e.price == null) return false;
    if (view.status === 'unpriced' && e.price != null) return false;
    if (view.status === 'fav' && !e.fav) return false;
    if (view.status === 'custom' && !item.custom) return false;
    if (view.q) {
      const loc = stallsOf(item.id).map((s) => `${stallSpot(s)} ${s.s || ''} ${s.m || ''}`).join(' ');
      const hay = `${item.name} ${item.en || ''} ${item.id} ${item.cat} ${e.note || ''} ${loc}`.toLowerCase();
      return view.q.split(/\s+/).every((t) => hay.includes(t));
    }
    return true;
  }

  function sorted(items) {
    const list = [...items];
    const p = (i) => entry(i.id).price;
    if (view.sort === 'price-desc' || view.sort === 'price-asc') {
      const dir = view.sort === 'price-desc' ? -1 : 1;
      list.sort((a, b) => {
        const pa = p(a), pb = p(b);
        if (pa == null && pb == null) return 0;
        if (pa == null) return 1;
        if (pb == null) return -1;
        return (pa - pb) * dir;
      });
    } else if (view.sort === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    } else if (view.sort === 'updated') {
      list.sort((a, b) => (entry(b.id).updated || 0) - (entry(a.id).updated || 0));
    }
    return list;
  }

  function renderSummary() {
    const items = allItems();
    const priced = items.filter((i) => hasPrice(i.id)).length;
    $('summary').textContent = `共 ${items.length} 項物品，已有價格 ${priced} 項`;
  }

  function renderTabs() {
    const counts = { 全部: 0 };
    for (const item of allItems()) {
      if (!matches(item, true)) continue;
      counts['全部']++;
      counts[item.cat] = (counts[item.cat] || 0) + 1;
    }
    const hasOther = state.custom.some((c) => c.cat === '其他');
    const cats = ['全部', ...CATEGORIES.filter((c) => c !== '其他' || hasOther || view.cat === '其他')];
    $('tabs').innerHTML = cats.map((c) =>
      `<button type="button" class="tab" role="tab" data-cat="${esc(c)}" aria-selected="${c === view.cat}">${esc(c)}<small>${counts[c] || 0}</small></button>`
    ).join('');
  }

  function rowHTML(item) {
    const e = entry(item.id);
    const priced = e.price != null;
    const sub = [item.en, item.custom ? '自訂' : `#${item.id}`].filter(Boolean).join(' · ');
    const date = fmtDate(e.updated);
    const loc = stallSummary(item.id);
    const locBtn = loc ? `<button type="button" class="loc" aria-expanded="${openStalls.has(item.id)}" title="查看攤位座標">${openStalls.has(item.id) ? '收合攤位' : '查看攤位'} · ${esc(loc)}</button>` : '';
    return `<div class="row${priced ? ' priced' : ''}" data-id="${esc(item.id)}">
      <button type="button" class="star" aria-pressed="${!!e.fav}" aria-label="收藏 ${esc(item.name)}">★</button>
      <div class="name"><strong>${esc(item.name)}</strong><span>${esc(sub)}</span>${locBtn}</div>
      <span class="badge" data-cat="${esc(item.cat)}">${esc(item.cat)}</span>
      <div class="price">
        <strong class="price-value">${priced ? fmt(e.price) : '—'}</strong>
        <small class="short">${priced ? shortPrice(e.price) : ''}</small>
      </div>
      <div class="note">${e.note ? esc(e.note) : '—'}</div>
      <div class="meta${!date ? ' blank' : ''}"><span class="date">${date}</span></div>
      ${stallsHTML(item.id)}
    </div>`;
  }

  function render() {
    const list = sorted(allItems().filter((i) => matches(i)));
    $('rows').innerHTML = list.map(rowHTML).join('');
    $('empty').hidden = list.length > 0;
    renderTabs();
    renderSummary();
  }

  const rows = $('rows');

  rows.addEventListener('click', (ev) => {
    const row = ev.target.closest('.row');
    if (!row) return;
    const id = row.dataset.id;
    if (ev.target.classList.contains('loc')) {
      if (openStalls.has(id)) openStalls.delete(id);
      else openStalls.add(id);
      render();
    } else if (ev.target.classList.contains('star')) {
      const fav = !entry(id).fav;
      if (fav) favs.add(id);
      else favs.delete(id);
      applyFavs();
      saveFavs();
      ev.target.setAttribute('aria-pressed', String(fav));
      if (view.status === 'fav') render();
    }
  });

  $('tabs').addEventListener('click', (ev) => {
    const tab = ev.target.closest('.tab');
    if (!tab) return;
    view.cat = tab.dataset.cat;
    render();
  });

  let searchTimer;
  $('search').addEventListener('input', (ev) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { view.q = ev.target.value.trim().toLowerCase(); render(); }, 120);
  });
  $('status').addEventListener('change', (ev) => { view.status = ev.target.value; render(); });
  $('sort').addEventListener('change', (ev) => { view.sort = ev.target.value; render(); });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === '/' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      ev.preventDefault();
      $('search').focus();
    }
  });

  applyFavs();
  render();
  startSync();
})();
