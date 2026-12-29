import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
const PROFILE = path.join(os.homedir(), '.ro-price-ragnago');

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: false,
  userDataDir: PROFILE,
  defaultViewport: null,
  args: ['--start-maximized'],
});
const page = (await browser.pages())[0] || await browser.newPage();
await page.goto('https://www.ragnago.com/market/', { waitUntil: 'domcontentloaded' });
console.log('請在打開的 Chrome 視窗登入 RagnaGO，並確認市集門票有效。登入成功後這個視窗會自動關閉。');

const started = Date.now();
while (Date.now() - started < 10 * 60 * 1000) {
  const me = await page.evaluate(async () => {
    const r = await fetch('/api/market/me');
    return r.json();
  }).catch(() => ({ signedIn: false }));
  const market = await page.evaluate(async () => {
    const r = await fetch('/api/market');
    return r.json();
  }).catch(() => ({ locked: true }));
  if (me.signedIn && !market.locked) {
    console.log(`已登入 ${me.name || ''}，市集可讀取`);
    await browser.close();
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 2000));
}

await browser.close();
throw new Error('等待登入逾時');
