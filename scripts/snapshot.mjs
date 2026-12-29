import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTRAS = {
  5326: '蝴蝶假面C',
  60120: 'RO寶石',
  60800: 'MVP獎盃',
  60603: '水獺',
  60676: '階級石',
  12114: '火 肯貝特',
  12115: '水 肯貝特',
  12116: '地 肯貝特',
};

function loadWindow(file) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx);
  return ctx.window;
}

function loadZhMap() {
  const map = new Map(Object.entries(EXTRAS));
  const file = path.join(ROOT, 'data', 'tw-items.txt');
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.trim().match(/^(\d+)#(.+)#$/);
    if (m) map.set(m[1], m[2].trim());
  }
  return map;
}

function slotOf(title) {
  const m = String(title || '').match(/\[(\d+)\]/);
  return m ? m[1] : '';
}

function catOf(type) {
  if (type === 'Card') return '卡片';
  if (type === 'Weapon' || type === 'Ammo') return '武器';
  if (type === 'Armor' || type === 'Shadowgear') return '防具';
  if (['Healing', 'Usable', 'Delayconsume', 'Cash'].includes(type)) return '消耗品';
  if (type === 'Petegg' || type === 'Petarmor') return '其他';
  return '材料';
}

export function buildSnapshot(listings) {
  const builtin = loadWindow('items.js').RO_ITEMS || [];
  const catalog = new Map(builtin.map(([cat, id, name, en]) => [String(id), { cat, name, en }]));
  const zh = loadZhMap();
  const grouped = new Map();

  for (const row of listings) {
    const id = String(row.item);
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(row);
  }

  const stalls = {};
  const entries = {};
  const custom = [];
  const names = { ...(loadWindow('names.js').RO_ZH_NAMES || {}) };
  const now = Date.now();

  for (const [id, rows] of grouped) {
    const list = rows
      .map((s) => ({
        t: s.town || '',
        m: s.map || '',
        x: Number(s.x) || 0,
        y: Number(s.y) || 0,
        p: Number(s.price) || 0,
        s: s.seller || '',
        n: Number(s.amount) || 1,
        ...(s.refine ? { r: Number(s.refine) } : {}),
        ...((s.cards || []).length ? { c: 1 } : {}),
      }))
      .filter((s) => s.p > 0)
      .sort((a, b) => a.p - b.p || a.x - b.x);
    if (!list.length) continue;
    stalls[id] = list;
    entries[id] = {
      price: list[0].p,
      note: `市場最低 · ${list.length}攤`,
      updated: now,
    };

    if (!catalog.has(id)) {
      const sample = rows[0];
      let name = zh.get(id) || names[id] || sample.title || sample.name || id;
      const slot = slotOf(sample.title);
      if (slot && !String(name).includes(`[${slot}]`)) name += ` [${slot}]`;
      name = String(name).slice(0, 60);
      names[id] = name;
      custom.push({
        id,
        name,
        en: String(sample.title || sample.name || '').slice(0, 80),
        cat: catOf(sample.type),
      });
    }
  }

  return { stalls, entries, custom, names, updated: now, listings: listings.length };
}

export function writeLocalFiles(snapshot) {
  fs.writeFileSync(path.join(ROOT, 'stalls.js'), `window.RO_STALLS=${JSON.stringify(snapshot.stalls)};\n`);
  fs.writeFileSync(path.join(ROOT, 'names.js'), `window.RO_ZH_NAMES=${JSON.stringify(snapshot.names)};\n`);
}
