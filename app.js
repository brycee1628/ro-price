(() => {
  const STORE_KEY = 'ro-prere-prices-v1';
  const CATEGORIES = ['卡片', 'MVP卡片', '武器', '防具', '頭飾', '飾品', '消耗品', '材料', '其他'];
  const $ = (id) => document.getElementById(id);

  const builtin = window.RO_ITEMS.map(([cat, id, name, en]) => ({ id: String(id), cat, name, en, custom: false }));
  builtin.sort((a, b) => {
    const c = CATEGORIES.indexOf(a.cat) - CATEGORIES.indexOf(b.cat);
    if (c) return c;
    return a.cat === '武器' || a.cat === '防具' ? Number(a.id) - Number(b.id) : 0;
  });

  let state = load();
  const view = { q: '', cat: '全部', status: 'all', sort: 'default' };

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return {
        entries: raw.entries && typeof raw.entries === 'object' ? raw.entries : {},
        custom: Array.isArray(raw.custom) ? raw.custom : [],
      };
    } catch {
      return { entries: {}, custom: [] };
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {
      toast('無法儲存到瀏覽器，請匯出 CSV 備份');
    }
  }

  const allItems = () => [...state.custom.map((c) => ({ ...c, custom: true })), ...builtin];
  const entry = (id) => state.entries[id] || {};
  const hasPrice = (id) => typeof entry(id).price === 'number';

  function update(id, patch, touch = true) {
    const next = { ...entry(id), ...patch };
    if (touch) next.updated = Date.now();
    if (next.price == null) delete next.price;
    if (!next.note) delete next.note;
    if (!next.fav) delete next.fav;
    if (next.price == null && !next.note && !next.fav) delete state.entries[id];
    else state.entries[id] = next;
    save();
  }

  // ---------- 價格格式 ----------
  const UNITS = {
    k: 1e3, m: 1e6, b: 1e9, g: 1e9,
    千: 1e3, 萬: 1e4, 万: 1e4, w: 1e4,
    百萬: 1e6, 百万: 1e6, 千萬: 1e7, 千万: 1e7,
    億: 1e8, 亿: 1e8,
  };

  // 回傳 null（空白）、數字，或 undefined（格式錯誤）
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

  // ---------- 篩選與排序 ----------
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

  // ---------- 畫面 ----------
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

  // ---------- 事件 ----------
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
      update(id, { note: t.value });
      refreshRow(row);
    }
  });

  rows.addEventListener('focusout', (ev) => {
    const t = ev.target;
    if (!t.classList.contains('price-input')) return;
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
      if (!item || !confirm(`確定刪除「${item.name}」？`)) return;
      state.custom = state.custom.filter((c) => c.id !== id);
      delete state.entries[id];
      save();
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

  // ---------- 新增物品 ----------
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

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = form.elements;
    const name = f.name.value.trim();
    const price = parsePrice(f.price.value);
    if (!name) { $('addError').textContent = '請輸入物品名稱'; return; }
    if (price === undefined) { $('addError').textContent = '價格格式不正確，例如 150000、150k 或 15萬'; return; }
    const item = { id: newId(), name, en: f.en.value.trim(), cat: f.cat.value };
    state.custom.unshift(item);
    save();
    const note = f.note.value.trim();
    if (price != null || note) update(item.id, { price, note });
    dialog.close();
    view.q = ''; view.status = 'all'; view.sort = 'default'; view.cat = '全部';
    $('search').value = ''; $('status').value = 'all'; $('sort').value = 'default';
    render();
    window.scrollTo({ top: 0 });
    toast(`已新增「${name}」`);
  });

  // ---------- CSV ----------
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

  function importCSV(text) {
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
        added++;
      }
      const prev = entry(item.id);
      const next = { ...prev };
      if (idx.price >= 0) next.price = price;
      if (idx.note >= 0) next.note = get(r, 'note');
      if (idx.fav >= 0) next.fav = /^(是|y|yes|1|true|★)$/i.test(get(r, 'fav'));
      const changed = (prev.price ?? null) !== (next.price ?? null) || (prev.note || '') !== (next.note || '') || !!prev.fav !== !!next.fav;
      if (!changed) continue;
      if ((prev.price ?? null) !== (next.price ?? null) || (prev.note || '') !== (next.note || '')) next.updated = Date.now();
      if (next.price == null) delete next.price;
      if (!next.note) delete next.note;
      if (!next.fav) delete next.fav;
      if (next.price == null && !next.note && !next.fav) delete state.entries[item.id];
      else state.entries[item.id] = next;
      updated++;
    }
    save();
    render();
    toast(`匯入完成：更新 ${updated} 項，新增 ${added} 項${skipped ? `，略過 ${skipped} 列` : ''}`);
  }

  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    importCSV(await file.text());
    ev.target.value = '';
  });

  $('clearBtn').addEventListener('click', () => {
    if (!confirm('確定清除所有價格與備註？收藏和自訂物品會保留。')) return;
    for (const [id, e] of Object.entries(state.entries)) {
      if (e.fav) state.entries[id] = { fav: true };
      else delete state.entries[id];
    }
    save();
    render();
    toast('已清除所有價格與備註');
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

  render();
})();
