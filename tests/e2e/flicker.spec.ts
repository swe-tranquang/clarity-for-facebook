import { expect, test } from '@playwright/test';
import { chain, feed, livePost, sprite } from '../fixtures';
import { BUILD, launch } from './extension';

interface Result {
  ads: number;
  hidden: number;
  /** Ads that reached the screen at least once, and the frames they spent there. */
  painted: number;
  frames: number;
  shift: number;
}

// Samples after every frame callback and layout, just before the frame is painted.
function sampler() {
  const tools = { frames: new Map<Element, number>(), shift: 0 };
  Object.assign(window, { clarityTest: tools });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
      if (!entry.hadRecentInput) tools.shift += entry.value;
    }
  }).observe({ type: 'layout-shift', buffered: true });
  const probe = document.createElement('i');
  probe.style.cssText = 'position:fixed;bottom:0;height:1px;display:block';
  let width = 1;
  new ResizeObserver(() => {
    for (const post of document.querySelectorAll('[data-ad]')) {
      const { top, bottom, height } = post.getBoundingClientRect();
      if (height > 0 && bottom > 0 && top < innerHeight && getComputedStyle(post.closest('[role="main"]')!).opacity !== '0') {
        tools.frames.set(post, (tools.frames.get(post) ?? 0) + 1);
      }
    }
  }).observe(probe);
  const tick = () => {
    if (!probe.isConnected) document.documentElement?.append(probe);
    width = 3 - width;
    probe.style.width = `${width}px`;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const item = (i: number) => {
  const html = livePost({ label: i % 3 ? 'b' : 'a', message: `Message ${i}<br><br><br><br><br>` });
  return i % 3 ? html : html.replace('<div class="child">', '<div class="child" data-ad>');
};
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => item(from + i)).join('');

const read = () => {
  const { frames, shift } = (window as unknown as { clarityTest: { frames: Map<Element, number>; shift: number } }).clarityTest;
  const ads = Array.from(document.querySelectorAll('[data-ad]'));
  return {
    ads: ads.length,
    hidden: ads.filter((ad) => !ad.getClientRects().length || !ad.getBoundingClientRect().height).length,
    painted: frames.size,
    frames: Array.from(frames.values()).reduce((a, b) => a + b, 0),
    shift: Math.round(shift * 1000) / 1000,
  };
};

async function measure(extension: string): Promise<{ load: Result; stream: Result }> {
  const sprites = sprite(chain('a', 'Ad') + chain('b', '2 h'));
  const app = await launch(feed(range(0, 12)) + sprites, extension);
  await app.page.addInitScript(sampler);
  await app.page.waitForTimeout(1000);
  await app.page.reload();
  await app.page.waitForTimeout(1500);
  const load = await app.page.evaluate(read);

  await app.page.evaluate(() => {
    const tools = (window as unknown as { clarityTest: { frames: Map<Element, number>; shift: number } }).clarityTest;
    tools.frames.clear();
    tools.shift = 0;
    document.querySelectorAll('[data-ad]').forEach((ad) => ad.removeAttribute('data-ad'));
  });
  // Facebook's own scripts leave little idle time: keep the main thread busy between frames.
  await app.page.evaluate(() => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const end = performance.now() + 6;
      while (performance.now() < end);
      setTimeout(() => channel.port2.postMessage(0));
    };
    channel.port2.postMessage(0);
    const burn = () => {
      const end = performance.now() + 9;
      while (performance.now() < end);
      requestAnimationFrame(burn);
    };
    requestAnimationFrame(burn);
  });
  // Three posts at a time, each batch landing in the middle of the screen.
  await app.page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div style="height:2000px"></div>'));
  for (let batch = 0; batch < 30; batch++) {
    await app.page.evaluate((html) => {
      const list = document.getElementById('feed')!;
      window.scrollBy(0, list.getBoundingClientRect().bottom - innerHeight / 2);
      list.insertAdjacentHTML('beforeend', html);
    }, range(12 + batch * 3, 15 + batch * 3));
    await app.page.waitForTimeout(60);
  }
  await app.page.waitForTimeout(2000);
  const stream = await app.page.evaluate(read);
  await app.close();
  return { load, stream };
}

test('ads are gone before they are painted', async () => {
  test.setTimeout(120_000);
  // COMPARE points at an earlier build to measure it the same way.
  const compare = process.env.COMPARE ? await measure(process.env.COMPARE) : null;
  const now = await measure(BUILD);
  if (compare) process.stdout.write(`flicker before ${JSON.stringify(compare)}\n`);
  process.stdout.write(`flicker after  ${JSON.stringify(now)}\n`);
  for (const result of [now.load, now.stream]) {
    expect(result.hidden).toBe(result.ads);
    expect(result.painted).toBe(0);
  }
  expect(now.stream.shift).toBeLessThan(0.1);
  if (compare) expect(now.stream.shift).toBeLessThanOrEqual(compare.stream.shift);
});
