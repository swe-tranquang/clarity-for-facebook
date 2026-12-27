// Usage: node store/screenshots/render.mjs <built extension dir> <output dir>
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { messages, root, serve, settings, stats, stub } from './lib.mjs';

const [build, out] = process.argv.slice(2).map((p) => path.resolve(p));
if (!out) throw new Error('usage: render.mjs <built extension dir> <output dir>');
const server = await serve(build);

const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });

async function shot(
  name,
  { locale = 'en', scheme = 'light', patch, tab = stats, rtl, scroll, act, check, flags = {}, ready = 'main section, .card', settle = 500, query = '' } = {}
) {
  const page = await browser.newPage({ viewport: { width: 360, height: 600 }, colorScheme: scheme, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (entry) => ['error', 'warning'].includes(entry.type()) && errors.push(entry.text()));
  const strings = messages(locale);
  if (rtl) strings.textDirection = { message: 'rtl' };
  await page.addInitScript(stub, { strings, settings: { ...settings, ...patch }, stats: tab, flags });
  await page.goto(`http://127.0.0.1:${server.address().port}/popup.html${query}`);
  await page.waitForSelector(ready);
  await page.waitForTimeout(settle);
  if (act) await act(page);
  if (scroll) await page.$eval('main', (el, to) => el.scrollTo(0, to), scroll);
  await page.waitForTimeout(settle);
  const result = check ? await check(page) : undefined;
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  await page.close();
  if (errors.length) console.log(name, errors);
  return result;
}

fs.mkdirSync(out, { recursive: true });
await shot('light');
await shot('dark', { scheme: 'dark' });
await shot('vi', { locale: 'vi' });
await shot('vi-bottom', { locale: 'vi', scroll: 9999 });
await shot('dark-bottom', { scheme: 'dark', scroll: 9999 });
await shot('rtl', { rtl: true });
await shot('off', { patch: { cleanMode: false } });
await shot('not-facebook', { tab: null });
await shot('failed-save', { flags: { failWrites: true }, act: (p) => p.click('.master') });
await shot('unreadable', { locale: 'vi', flags: { failReads: true }, ready: 'main p' });
await shot('settings', { locale: 'vi', act: (p) => p.click('.brand button.icon-button') });
await shot('de', { locale: 'de' });

await browser.close();
server.close();
