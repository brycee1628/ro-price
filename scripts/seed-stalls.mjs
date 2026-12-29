import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { commitWrites, setDoc } from './firestore-admin.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'stalls.js'), 'utf8'), ctx);
const stalls = ctx.window.RO_STALLS || {};
const writes = Object.entries(stalls).map(([id, list]) => setDoc('stalls', id, { list }));
writes.push(setDoc('meta', 'market', {
  updated: Date.now(),
  items: Object.keys(stalls).length,
  listings: Object.values(stalls).reduce((n, list) => n + list.length, 0),
  source: 'snapshot',
}));
await commitWrites(writes);
console.log(`seeded ${Object.keys(stalls).length} stall docs`);
