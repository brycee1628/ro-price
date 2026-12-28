(() => {
  const OLD_STORE_KEY = 'ro-prere-prices-v1';
  const CACHE_KEY = 'ro-prere-shared-cache-v1';
  const FAV_KEY = 'ro-prere-favs-v1';
  const CATEGORIES = ['卡片', 'MVP卡片', '武器', '防具', '頭飾', '飾品', '消耗品', '材料', '其他'];
  const $ = (id) => document.getElementById(id);

  const builtin = window.RO_ITEMS.map(([cat, id, name, en]) => ({ id: String(id), cat, name, en, custom: false }));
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
  const remote = { entries: null, custom: null };
  const noteTimers = new Map();
  let pendingRender = false;
  let migrated = false;
  let writing = 0;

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
      return normalizeState(raw);
    } catch {
      return { entries: {}, custom: [] };
    }
  }

  function saveCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        entries: sharedEntries(),
        custom: state.custom,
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

  const allItems = () => [...state.custom.map((c) => ({ ...c, custom: true })), ...builtin];
  const entry = (id) => state.entries[id] || {};
  const hasPrice = (id) => typeof entry(id).price === 'number';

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

  function isEditing() {
    const el = document.activeElement;
    return !!(el && (el.classList.contains('price-input') || el.classList.contains('note-input')));
  }

  function scheduleRender() {
    if (isEditing()) {
      pendingRender = true;
      renderSummary();
      return;
    }
    pendingRender = false;
    render();
  }

  function update(id, patch, touch = true, persist = true) {
    const next = { ...entry(id), ...patch };
    if (touch) next.updated = Date.now();
    if (next.price == null) delete next.price;
    if (!next.note) delete next.note;
    if (patch.fav === true) favs.add(id);
    if (patch.fav === false) favs.delete(id);
    if (favs.has(id)) next.fav = true;
    else delete next.fav;
    if (next.price == null && !next.note && !next.fav) delete state.entries[id];
    else state.entries[id] = next;
    saveFavs();
    saveCache();
    if (persist && ('price' in patch || 'note' in patch)) persistEntry(id);
  }

  async function persistEntry(id) {
    const e = entry(id);
    const payload = {};
    if (typeof e.price === 'number') payload.price = e.price;
    if (e.note) payload.note = e.note;
    if (e.updated) payload.updated = e.updated;
    writing++;
    setSync('正在同步…');
    try {
      const ref = db.collection('entries').doc(id);
      if (payload.price == null && !payload.note) await ref.delete();
      else await ref.set(payload);
      setSync(writing > 1 ? '正在同步…' : '已同步 · 所有人共用同一份價格', 'ok');
    } catch (err) {
      console.error(err);
      setSync('同步失敗，變更暫存在這台裝置', 'err');
      toast('無法同步到雲端，請稍後再試');
    } finally {
      writing = Math.max(0, writing - 1);
    }
  }

  async function persistCustom(item) {
    writing++;
    setSync('正在同步…');
    try {
      await db.collection('custom').doc(item.id).set({
        name: item.name,
        en: item.en || '',
        cat: item.cat,
      });
      setSync('已同步 · 所有人共用同一份價格', 'ok');
    } catch (err) {
      console.error(err);
      setSync('同步失敗，變更暫存在這台裝置', 'err');
      toast('無法同步自訂物品');
    } finally {
      writing = Math.max(0, writing - 1);
    }
  }

  async function deleteCustomRemote(id) {
    writing++;
    try {
      await db.collection('custom').doc(id).delete();
      await db.collection('entries').doc(id).delete();
    } catch (err) {
      console.error(err);
      toast('刪除同步失敗');
    } finally {
      writing = Math.max(0, writing - 1);
    }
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
    scheduleRender();
    if (!writing) setSync('已同步 · 所有人共用同一份價格', 'ok');
  }

  async function migrateLocalIfNeeded() {
    if (migrated || !remote.entries || !remote.custom) return;
    migrated = true;
    const remoteEmpty = Object.keys(remote.entries).length === 0 && remote.custom.length === 0;
    if (!remoteEmpty) return;
    let old;
    try {
      old = JSON.parse(localStorage.getItem(OLD_STORE_KEY) || 'null');
    } catch {
      old = null;
    }
    if (!old) return;
    const batch = db.batch();
    let ops = 0;
    for (const item of Array.isArray(old.custom) ? old.custom : []) {
      if (!item?.id || !item?.name) continue;
      batch.set(db.collection('custom').doc(String(item.id)), {
        name: String(item.name).slice(0, 60),
        en: String(item.en || '').slice(0, 80),
        cat: CATEGORIES.includes(item.cat) ? item.cat : '其他',
      });
      ops++;
    }
    for (const [id, e] of Object.entries(old.entries || {})) {
      const payload = {};
      if (typeof e?.price === 'number') payload.price = e.price;
      if (e?.note) payload.note = String(e.note).slice(0, 120);
      if (e?.updated) payload.updated = e.updated;
      if (payload.price == null && !payload.note) continue;
      batch.set(db.collection('entries').doc(String(id)), payload);
      ops++;
    }
    if (!ops) return;
    try {
      await batch.commit();
      toast('已把本機價格上傳成共用資料');
    } catch (err) {
      console.error(err);
    }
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
      migrateLocalIfNeeded();
    }, (err) => {
      console.error(err);
      setSync('無法連線共用資料，目前顯示本機快取', 'err');
    });

    db.collection('custom').onSnapshot((snap) => {
      remote.custom = snap.docs.map((doc) => {
        const c = doc.data() || {};
        return { id: doc.id, name: c.name || '', en: c.en || '', cat: c.cat || '其他' };
      });
      applyRemote();
      migrateLocalIfNeeded();
    }, (err) => {
      console.error(err);
      setSync('無法連線共用資料，目前顯示本機快取', 'err');
    });
  }

  // ---------- 價格格式 ----------
  const UNITS = {
    k: 1e3, m: 1e6, b: 1e9, g: 1e9,
    千: 1e3, 萬: 1e4, 万: 1e4, w: 1e4,
    百萬: 1e6, 百万: 1e6, 千萬: 1e7, 千万: 1e7,
    億: 1e8, 亿: 1e8,
  };

  function parsePrice(text) {
    let s = String(text ?? '').normalize('NFKC').trim().toLowerCase();
    s = s.replace(/[,\s]/g, '').replace(/(zeny|z)$/, '');
    if (!s) return null;
    const m = s.match(/^(\d+(?:\.\d+)?|\.\d+)([a-z\u4e00-\u9fff]*)$/);
    if (!m) return undefined;
    const unit = m[2] ? UNITS[m[2]] : 1;
    if (!unit) return undefined;
    const value = Math.round(parseFloat(m[1]) * unit);
    return Number.isSafeInteger(value) ? value : undefined;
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
      const hay = `${item.name} ${item.en || ''} ${item.custom ? '' : item.id} ${item.cat} ${e.note || ''}`.toLowerCase();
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
    $('summary').textContent = `共 ${items.length} 項物品，已填價格 ${priced} 項`;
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
    return `<div class="row${priced ? ' priced' : ''}" data-id="${esc(item.id)}">
      <button type="button" class="star" aria-pressed="${!!e.fav}" aria-label="收藏 ${esc(item.name)}">★</button>
      <div class="name"><strong>${esc(item.name)}</strong><span>${esc(sub)}</span></div>
      <span class="badge" data-cat="${esc(item.cat)}">${esc(item.cat)}</span>
      <div class="price">
        <input type="text" class="price-input" value="${priced ? fmt(e.price) : ''}" placeholder="輸入價格" aria-label="${esc(item.name)} 價格" autocomplete="off">
        <small class="short">${priced ? shortPrice(e.price) : ''}</small>
      </div>
      <div class="note"><input type="text" class="note-input" value="${esc(e.note || '')}" maxlength="120" placeholder="備註" aria-label="${esc(item.name)} 備註"></div>
      <div class="meta${!date && !item.custom ? ' blank' : ''}"><span class="date">${date}</span>${item.custom ? `<button type="button" class="del" aria-label="刪除 ${esc(item.name)}" title="刪除">✕</button>` : ''}</div>
    </div>`;
  }

  function render() {
    const list = sorted(allItems().filter((i) => matches(i)));
    $('rows').innerHTML = list.map(rowHTML).join('');
    $('empty').hidden = list.length > 0;
    renderTabs();
    renderSummary();
  }

  function refreshRow(row) {
    const id = row.dataset.id;
    const e = entry(id);
    row.classList.toggle('priced', e.price != null);
    const meta = row.querySelector('.meta');
    meta.querySelector('.date').textContent = fmtDate(e.updated);
    meta.classList.toggle('blank', !e.updated && !meta.querySelector('.del'));
    renderSummary();
  }

  const rows = $('rows');

  rows.addEventListener('input', (ev) => {
    const t = ev.target;
    const row = t.closest('.row');
    if (!row) return;
    const id = row.dataset.id;
    if (t.classList.contains('price-input')) {
      const v = parsePrice(t.value);
      const short = row.querySelector('.short');
      t.classList.toggle('invalid', v === undefined);
      short.classList.toggle('err', v === undefined);
      if (v === undefined) { short.textContent = '價格格式不正確'; return; }
      short.textContent = v == null ? '' : shortPrice(v);
    } else if (t.classList.contains('note-input')) {
      update(id, { note: t.value }, true, false);
      refreshRow(row);
      clearTimeout(noteTimers.get(id));
      noteTimers.set(id, setTimeout(() => persistEntry(id), 400));
    }
  });

  rows.addEventListener('focusout', (ev) => {
    const t = ev.target;
    if (t.classList.contains('price-input')) {
      const row = t.closest('.row');
      const v = parsePrice(t.value);
      if (v !== undefined && (entry(row.dataset.id).price ?? null) !== v) {
        update(row.dataset.id, { price: v });
        refreshRow(row);
      }
      const e = entry(row.dataset.id);
      t.classList.remove('invalid');
      t.value = e.price != null ? fmt(e.price) : '';
      const short = row.querySelector('.short');
      short.classList.remove('err');
      short.textContent = e.price != null ? shortPrice(e.price) : '';
    } else if (t.classList.contains('note-input')) {
      const id = t.closest('.row').dataset.id;
      clearTimeout(noteTimers.get(id));
      persistEntry(id);
    }
    if (pendingRender) scheduleRender();
  });

  rows.addEventListener('focusin', (ev) => {
    if (ev.target.classList.contains('price-input')) ev.target.select();
  });

  rows.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing) return;
    const t = ev.target;
    if (!t.classList.contains('price-input')) return;
    ev.preventDefault();
    const next = t.closest('.row').nextElementSibling;
    if (next) next.querySelector('.price-input').focus();
    else t.blur();
  });

  rows.addEventListener('click', (ev) => {
    const row = ev.target.closest('.row');
    if (!row) return;
    const id = row.dataset.id;
    if (ev.target.classList.contains('star')) {
      const fav = !entry(id).fav;
      update(id, { fav }, false);
      ev.target.setAttribute('aria-pressed', String(fav));
      if (view.status === 'fav') render();
    } else if (ev.target.classList.contains('del')) {
      const item = state.custom.find((c) => c.id === id);
      if (!item || !confirm(`確定刪除「${item.name}」？這會從共用清單移除。`)) return;
      state.custom = state.custom.filter((c) => c.id !== id);
      delete state.entries[id];
      favs.delete(id);
      saveFavs();
      saveCache();
      deleteCustomRemote(id);
      render();
      toast('已刪除物品');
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
    if (ev.key === '/' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && !$('addDialog').open) {
      ev.preventDefault();
      $('search').focus();
    }
  });

  const dialog = $('addDialog');
  const form = $('addForm');
  $('addCat').innerHTML = CATEGORIES.map((c) => `<option>${c}</option>`).join('');

  function openAdd(name = '') {
    form.reset();
    $('addError').textContent = '';
    form.elements.name.value = name;
    form.elements.cat.value = view.cat === '全部' ? '其他' : view.cat;
    dialog.showModal();
    form.elements.name.focus();
  }

  const newId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  $('addBtn').addEventListener('click', () => openAdd());
  $('emptyAdd').addEventListener('click', () => openAdd($('search').value.trim()));
  $('cancelAdd').addEventListener('click', () => dialog.close());

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = form.elements;
    const name = f.name.value.trim();
    const price = parsePrice(f.price.value);
    if (!name) { $('addError').textContent = '請輸入物品名稱'; return; }
    if (price === undefined) { $('addError').textContent = '價格格式不正確，例如 150000、150k 或 15萬'; return; }
    const item = { id: newId(), name, en: f.en.value.trim(), cat: f.cat.value };
    state.custom.unshift(item);
    saveCache();
    await persistCustom(item);
    const note = f.note.value.trim();
    if (price != null || note) update(item.id, { price, note });
    dialog.close();
    view.q = ''; view.status = 'all'; view.sort = 'default'; view.cat = '全部';
    $('search').value = ''; $('status').value = 'all'; $('sort').value = 'default';
    render();
    window.scrollTo({ top: 0 });
    toast(`已新增「${name}」`);
  });

  const HEADERS = ['物品ID', '分類', '物品名稱', '英文名稱', '價格', '備註', '收藏', '更新時間'];
  const csvCell = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  $('exportBtn').addEventListener('click', () => {
    const lines = [HEADERS.join(',')];
    for (const item of allItems()) {
      const e = entry(item.id);
      lines.push([
        item.id, item.cat, item.name, item.en || '', e.price ?? '', e.note || '',
        e.fav ? '是' : '', e.updated ? new Date(e.updated).toLocaleString('zh-TW', { hour12: false }) : '',
      ].map(csvCell).join(','));
    }
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `RO擺攤價格表_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('已匯出 CSV');
  });

  function parseCSV(text) {
    const out = [];
    let row = [], cell = '', quoted = false;
    text = text.replace(/^\ufeff/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); out.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    return out.filter((r) => r.some((x) => x.trim()));
  }

  async function importCSV(text) {
    const data = parseCSV(text);
    if (!data.length) { toast('CSV 是空的'); return; }
    const head = data[0].map((h) => h.trim());
    const col = (...names) => head.findIndex((h) => names.includes(h));
    let idx = {
      id: col('物品ID', 'ID', 'id'), cat: col('分類', '類別'), name: col('物品名稱', '名稱', '物品'),
      en: col('英文名稱', '英文'), price: col('價格', '擺攤價格'), note: col('備註'), fav: col('收藏'),
    };
    let body = data.slice(1);
    if (idx.name < 0 && idx.id < 0) {
      idx = { id: -1, cat: -1, name: 0, en: -1, price: 1, note: 2, fav: -1 };
      body = data;
    }
    const get = (r, k) => (idx[k] >= 0 ? (r[idx[k]] || '').trim() : '');
    const items = allItems();
    const byId = new Map(items.map((i) => [i.id, i]));
    const byName = new Map(items.map((i) => [i.name, i]));
    let updated = 0, added = 0, skipped = 0;
    const customWrites = [];
    const entryWrites = [];

    for (const r of body) {
      const name = get(r, 'name');
      let item = byId.get(get(r, 'id')) || byName.get(name);
      const price = parsePrice(get(r, 'price'));
      if (price === undefined) { skipped++; continue; }
      if (!item) {
        if (!name) { skipped++; continue; }
        const cat = CATEGORIES.includes(get(r, 'cat')) ? get(r, 'cat') : '其他';
        item = { id: newId(), name, en: get(r, 'en'), cat };
        state.custom.push(item);
        byName.set(name, item);
        customWrites.push(item);
        added++;
      }
      const prev = entry(item.id);
      const next = { ...prev };
      if (idx.price >= 0) next.price = price;
      if (idx.note >= 0) next.note = get(r, 'note');
      if (idx.fav >= 0) {
        next.fav = /^(是|y|yes|1|true|★)$/i.test(get(r, 'fav'));
        if (next.fav) favs.add(item.id);
        else favs.delete(item.id);
      }
      const changed = (prev.price ?? null) !== (next.price ?? null) || (prev.note || '') !== (next.note || '') || !!prev.fav !== !!next.fav;
      if (!changed) continue;
      if ((prev.price ?? null) !== (next.price ?? null) || (prev.note || '') !== (next.note || '')) next.updated = Date.now();
      if (next.price == null) delete next.price;
      if (!next.note) delete next.note;
      if (!next.fav) delete next.fav;
      if (next.price == null && !next.note && !next.fav) delete state.entries[item.id];
      else state.entries[item.id] = next;
      if ((prev.price ?? null) !== (next.price ?? null) || (prev.note || '') !== (next.note || '')) {
        entryWrites.push(item.id);
      }
      updated++;
    }

    saveFavs();
    saveCache();
    render();
    try {
      for (const item of customWrites) await persistCustom(item);
      for (const id of entryWrites) await persistEntry(id);
      toast(`匯入完成：更新 ${updated} 項，新增 ${added} 項${skipped ? `，略過 ${skipped} 列` : ''}`);
    } catch {
      toast('匯入已套用，但部分同步失敗');
    }
  }

  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    importCSV(await file.text());
    ev.target.value = '';
  });

  $('clearBtn').addEventListener('click', async () => {
    if (!confirm('確定清除所有共用價格與備註？收藏會保留，所有人都會看到清除後的結果。')) return;
    for (const [id, e] of Object.entries(state.entries)) {
      if (e.fav) state.entries[id] = { fav: true };
      else delete state.entries[id];
    }
    saveCache();
    render();
    try {
      const snap = await db.collection('entries').get();
      const docs = snap.docs;
      for (let i = 0; i < docs.length; i += 400) {
        const batch = db.batch();
        docs.slice(i, i + 400).forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
      }
      toast('已清除所有共用價格與備註');
    } catch (err) {
      console.error(err);
      toast('清除同步失敗');
    }
  });

  let toastTimer;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  window.addEventListener('pagehide', () => {
    if (document.activeElement?.classList.contains('price-input')) document.activeElement.blur();
  });

  applyFavs();
  render();
  startSync();
})();
