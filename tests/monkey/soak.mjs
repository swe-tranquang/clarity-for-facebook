// R5 over long use: refreshes the feed many times and compares heap and long tasks with cleaning on and off.
//   node tests/monkey/soak.mjs [rounds]
import { openBrowser, yieldToPerf } from './run.mjs';

const rounds = Number(process.argv[2] ?? 150);
await yieldToPerf();
const browser = await openBrowser();
for (const cleanMode of [false, true]) {
  const settings = { cleanMode, removeSponsored: true, removeSuggested: true, removeUnjoinedGroups: true, mutedWords: ['zzqx'] };
  await browser.worker.evaluate((v) => globalThis.chrome.storage.sync.set({ clarity_settings: v }), settings);
  browser.config = { seed: 3, lang: 'en', lateRate: 0.1, order: 'url', ariaHidden: true, keepHome: false, settings };
  const page = await browser.context.newPage();
  await page.goto('https://www.facebook.com/');
  await page.waitForTimeout(500);
  const cdp = await browser.context.newCDPSession(page);
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    return ((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6).toFixed(1);
  };
  await page.evaluate(() => {
    window.tasks = [];
    new PerformanceObserver((list) => list.getEntries().forEach((t) => window.tasks.push(t.duration))).observe({ type: 'longtask' });
  });
  const samples = [];
  for (let i = 1; i <= rounds; i++) {
    for (const type of ['home', 'load', 'scroll', 'sprite']) {
      await page.evaluate((t) => window.mock.act(t, 0.9), type);
      await page.waitForTimeout(type === 'home' ? 260 : 30);
    }
    if (i % Math.ceil(rounds / 5) === 0) samples.push(`${i}: ${await heap()} MB`);
  }
  const tasks = await page.evaluate(() => window.tasks);
  console.log(`cleaning ${cleanMode ? 'on ' : 'off'} heap ${samples.join(', ')} | tasks over 50 ms: ${tasks.length}, longest ${Math.round(Math.max(0, ...tasks))} ms`);
  await page.close();
}
await browser.context.close();
