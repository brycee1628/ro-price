import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { commitWrites, deleteDoc, listDocs, setDoc } from './firestore-admin.mjs';
import { buildSnapshot, writeLocalFiles } from './snapshot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
const PROFILE = path.join(os.homedir(), '.ro-price-ragnago');
const LOCK = path.join(ROOT, '.ro-price-update.lock');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function crawl(page) {
  const me = await page.evaluate(async () => (await fetch('/api/market/me')).json());
  if (!me.signedIn) throw new Error('尚未登入 RagnaGO，請先執行 npm run login-market');
  const first = await page.evaluate(async () => (await fetch('/api/market?view=stalls&page=1')).json());
  if (first.locked) throw new Error('市集門票無效或已過期');

  const vendors = [...(first.vendors || [])];
  const pages = first.pages || 1;
  for (let p = 2; p <= pages; p++) {
    const data = await page.evaluate(async (pageNo) => (await fetch(`/api/market?view=stalls&page=${pageNo}`)).json(), p);
    vendors.push(...(data.vendors || []));
    await sleep(80);
  }

  const listings = [];
  for (let i = 0; i < vendors.length; i++) {
    const store = vendors[i].store;
    const data = await page.evaluate(async (id) => (await fetch(`/api/market?shop=${id}`)).json(), store);
    listings.push(...(data.items || []));
    if (i % 40 === 0) console.log(`shop ${i + 1}/${vendors.length} listings ${listings.length}`);
    await sleep(60);
  }
  return { vendors: vendors.length, listings, meta: first };
}

async function publish(snapshot, stallCount) {
  const oldStalls = await listDocs('stalls');
  const oldCustom = await listDocs('custom');
  const oldEntries = await listDocs('entries');
  const writes = [];

  for (const [id, list] of Object.entries(snapshot.stalls)) writes.push(setDoc('stalls', id, { list }));
  for (const [id, entry] of Object.entries(snapshot.entries)) writes.push(setDoc('entries', id, entry));
  for (const item of snapshot.custom) writes.push(setDoc('custom', item.id, { name: item.name, en: item.en, cat: item.cat }));
  writes.push(setDoc('meta', 'market', {
    updated: snapshot.updated,
    items: Object.keys(snapshot.stalls).length,
    listings: snapshot.listings,
    stalls: stallCount,
    source: 'ragnago',
  }));

  const keepStalls = new Set(Object.keys(snapshot.stalls));
  const keepCustom = new Set(snapshot.custom.map((c) => c.id));
  const keepEntries = new Set(Object.keys(snapshot.entries));
  for (const doc of oldStalls) if (!keepStalls.has(doc.id)) writes.push(deleteDoc('stalls', doc.id));
  for (const doc of oldCustom) if (!keepCustom.has(doc.id)) writes.push(deleteDoc('custom', doc.id));
  for (const doc of oldEntries) if (!keepEntries.has(doc.id)) writes.push(deleteDoc('entries', doc.id));

  await commitWrites(writes);
}

if (fs.existsSync(LOCK)) {
  const age = Date.now() - fs.statSync(LOCK).mtimeMs;
  if (age < 20 * 60 * 1000) {
    console.log('已有更新在執行，略過這次');
    process.exit(0);
  }
}
fs.writeFileSync(LOCK, String(process.pid));

let browser;
try {
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: PROFILE,
    args: ['--disable-gpu'],
  });
  const page = await browser.newPage();
  await page.goto('https://www.ragnago.com/market/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  const crawled = await crawl(page);
  const snapshot = buildSnapshot(crawled.listings);
  writeLocalFiles(snapshot);
  await publish(snapshot, crawled.vendors);
  console.log(`updated ${Object.keys(snapshot.stalls).length} items, ${snapshot.listings} listings, ${crawled.vendors} stalls`);
} finally {
  if (browser) await browser.close();
  fs.rmSync(LOCK, { force: true });
}
