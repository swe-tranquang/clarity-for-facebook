import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { feed } from '../fixtures';
import { BUILD, launch } from './extension';

interface TraceEvent {
  name: string;
  ph: string;
  pid: number;
  tid: number;
  dur?: number;
  args?: { name?: string };
}

async function measure(extension: string | null, live: boolean) {
  const app = await launch(feed(''), extension);
  // The old background page resets settings on install, so write ours after it.
  if (extension) {
    await app.page.waitForTimeout(1000);
    await app.settings({ cleanMode: true });
    await app.page.reload();
  }
  await app.page.waitForTimeout(1000);

  const cdp = await app.context.newCDPSession(app.page);
  const events: TraceEvent[] = [];
  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...(value as unknown as TraceEvent[])));
  await cdp.send('Performance.enable');
  const metric = async (name: string) =>
    (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === name)!.value * 1000;
  const before = await metric('ScriptDuration');
  await cdp.send('Tracing.start', { categories: 'toplevel,devtools.timeline,__metadata', transferMode: 'ReportEvents' });

  // 500 posts, 10 every 40 ms; every 10th is an ad.
  await app.page.evaluate(async (live) => {
    document.body.insertAdjacentHTML('beforeend', '<div id="sprite" style="height:0;overflow:hidden"></div>');
    const list = document.getElementById('feed')!;
    const filler = Array.from({ length: 60 }, (_, i) => `<div><span dir="auto">line ${i} of some text</span></div>`).join('');
    for (let i = 0; i < 500; ) {
      let batch = '';
      let labels = '';
      for (let j = 0; j < 10; j++, i++) {
        const text = i % 10 ? '2 h' : live ? 'Ad' : 'Sponsored';
        const slot = live ? `<svg><use xlink:href="#l${i}-0"></use></svg>` : `<span>${text}</span>`;
        if (live) {
          for (let hop = 0; hop < 13; hop++) {
            const inner = hop < 12 ? `<use xlink:href="#l${i}-${hop + 1}"></use>` : `<text>${text}</text>`;
            labels += `<svg id="l${i}-${hop}">${inner}</svg>`;
          }
        }
        batch += `<div class="post"><div><div ${live ? '' : `aria-posinset="${i + 1}"`}>
          <div class="header"><div data-ad-rendering-role="profile_name"><h4><a href="/someone"><span>Someone</span></a></h4></div>
          <a href="/?x=${i}">${slot}</a><div aria-haspopup="menu"></div></div>
          <div data-ad-rendering-role="story_message">An ordinary message number ${i}</div>${filler}
          <div data-ad-rendering-role="like_button">Like</div></div></div></div>`;
      }
      document.getElementById('sprite')!.insertAdjacentHTML('beforeend', labels);
      list.insertAdjacentHTML('beforeend', batch);
      await new Promise((done) => setTimeout(done, 40));
    }
  }, live);
  await app.page.waitForTimeout(5000);

  const script = (await metric('ScriptDuration')) - before;
  const complete = new Promise<void>((done) => cdp.once('Tracing.tracingComplete', () => done()));
  await cdp.send('Tracing.end');
  await complete;
  const main = events.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain' && events.some((t) => t.pid === e.pid && t.name === 'ParseHTML'));
  const tasks = events.filter(
    (e) => e.ph === 'X' && e.pid === main?.pid && e.tid === main?.tid && /RunTask$|RunTask::/.test(e.name)
  );
  const hidden = await app.page.evaluate(
    () => Array.from(document.querySelectorAll('.post')).filter((el) => !el.getClientRects().length || el.getBoundingClientRect().height === 0).length
  );
  await app.close();
  const durations = tasks.map((task) => (task.dur ?? 0) / 1000);
  return { script: Math.round(script), longest: Math.round(Math.max(...durations)), over50: durations.filter((d) => d > 50).length, hidden };
}

for (const [structure, live] of [['saved-sample', false], ['live', true]] as const) {
  test(`500 posts streaming in, ${structure} structure`, async () => {
    test.skip(!process.env.PERF, 'run with npm run test:perf');
    test.setTimeout(240_000);
    const baseline = execFileSync('node', [resolve(__dirname, '../../scripts/build-baseline.js'), 'main']).toString();
    try {
      const results: Record<string, Awaited<ReturnType<typeof measure>>[]> = {};
      for (let round = 0; round < 3; round++) {
        for (const [label, extension] of [['no extension', null], ['main', baseline], ['this branch', BUILD]] as const) {
          (results[label] ??= []).push(await measure(extension, live));
        }
      }
      for (const [label, runs] of Object.entries(results)) {
        process.stdout.write(`${structure} ${label.padEnd(14)} ${JSON.stringify(runs)}\n`);
      }
      for (const run of results['this branch']) expect(run.hidden).toBe(50);
    } finally {
      rmSync(resolve(baseline, '../..'), { recursive: true, force: true });
    }
  });
}

async function longScroll(extension: string | null) {
  const app = await launch(feed('') + '<div id="chat"></div>', extension);
  await app.page.waitForTimeout(1000);
  const cdp = await app.context.newCDPSession(app.page);
  await cdp.send('Performance.enable');
  const script = async () =>
    (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration')!.value * 1000;

  await app.page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="sprite" style="height:0;overflow:hidden"></div>');
    const tools = window as unknown as { grow(to: number): Promise<void>; chat(): Promise<void>; slowest: number };
    const filler = Array.from({ length: 20 }, (_, i) => `<div><span dir="auto">line ${i}</span></div>`).join('');
    const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
    let count = 0;
    tools.slowest = 0;
    new PerformanceObserver((list) => {
      for (const task of list.getEntries()) tools.slowest = Math.max(tools.slowest, task.duration);
    }).observe({ type: 'longtask' });
    tools.grow = async (to) => {
      while (count < to) {
        let batch = '';
        let labels = '';
        for (let j = 0; j < 10; j++, count++) {
          for (let hop = 0; hop < 13; hop++) {
            const inner = hop < 12 ? `<use xlink:href="#l${count}-${hop + 1}"></use>` : `<text>${count % 10 ? '2 h' : 'Ad'}</text>`;
            labels += `<svg id="l${count}-${hop}">${inner}</svg>`;
          }
          batch += `<div class="post"><div>
            <div class="header"><div data-ad-rendering-role="profile_name"><h4><a href="/someone"><span>Someone</span></a></h4></div>
            <a href="/?x=${count}"><svg><use xlink:href="#l${count}-0"></use></svg></a><div aria-haspopup="menu"></div></div>
            <div data-ad-rendering-role="story_message">An ordinary message number ${count}</div>${filler}
            <div data-ad-rendering-role="like_button">Like</div></div></div>`;
        }
        document.getElementById('sprite')!.insertAdjacentHTML('beforeend', labels);
        document.getElementById('feed')!.insertAdjacentHTML('beforeend', batch);
        await pause(40);
      }
    };
    // Mutations that have nothing to do with the feed, like an open chat.
    tools.chat = async () => {
      const chat = document.getElementById('chat')!;
      for (let i = 0; i < 100; i++) {
        chat.insertAdjacentHTML('beforeend', `<div id="m${i}"><span>message ${i}</span></div>`);
        if (chat.childElementCount > 20) chat.firstElementChild!.remove();
        await pause(20);
      }
    };
  });

  const phase = async (retained: number) => {
    await app.page.evaluate((to) => (window as any).grow(to), retained); // eslint-disable-line @typescript-eslint/no-explicit-any
    await app.page.waitForTimeout(3000);
    await app.page.evaluate(() => ((window as unknown as { slowest: number }).slowest = 0));
    let before = await script();
    await app.page.evaluate(() => (window as any).chat()); // eslint-disable-line @typescript-eslint/no-explicit-any
    await app.page.waitForTimeout(500);
    const chat = (await script()) - before;
    before = await script();
    await app.page.evaluate((to) => (window as any).grow(to), retained + 50); // eslint-disable-line @typescript-eslint/no-explicit-any
    await app.page.waitForTimeout(1500);
    const posts = (await script()) - before;
    const longTask = await app.page.evaluate(() => (window as unknown as { slowest: number }).slowest);
    return { retained, chat: Math.round(chat), posts: Math.round(posts), longTask: Math.round(longTask) };
  };

  const early = await phase(100);
  const late = await phase(1000);
  const hidden = await app.page.locator('.post[data-clarity]').count();
  await app.close();
  return { early, late, hidden };
}

test('cost does not grow with a long scroll', async () => {
  test.skip(!process.env.PERF, 'run with npm run test:perf');
  test.setTimeout(240_000);
  // COMPARE can point at another build to measure it the same way.
  const builds = [['no extension', null], ['this branch', BUILD], ['compare', process.env.COMPARE]] as const;
  for (const [label, extension] of builds) {
    if (extension === undefined) continue;
    const result = await longScroll(extension);
    process.stdout.write(`long scroll ${label.padEnd(14)} ${JSON.stringify(result)}\n`);
    if (label !== 'this branch') continue;
    expect(result.hidden).toBe(105);
    // Script time includes the fake page's own work, so allow for noise.
    expect(result.late.chat).toBeLessThan(result.early.chat * 2 + 40);
    expect(result.late.posts).toBeLessThan(result.early.posts * 2 + 40);
  }
});

// Times every entry into the content script, forced layout included.
const PROBE = `(() => {
  let max = 0;
  const root = () => document.documentElement;
  const timed = (run) => function (...args) {
    if (root().dataset.engineReset) { max = 0; delete root().dataset.engineReset; }
    const start = performance.now();
    try { return run.apply(this, args); } finally {
      const took = performance.now() - start;
      if (took > max + 0.5) root().dataset.engineMax = String((max = took));
    }
  };
  const Observer = window.MutationObserver;
  window.MutationObserver = class extends Observer { constructor(run) { super(timed(run)); } };
  for (const name of ['requestAnimationFrame', 'requestIdleCallback', 'setTimeout']) {
    const native = window[name].bind(window);
    window[name] = (run, ...rest) => native(timed(run), ...rest);
  }
  const changed = chrome.storage.onChanged;
  const add = changed.addListener.bind(changed);
  changed.addListener = (run) => add(timed(run));
})();
`;

function instrumented(extension: string): string {
  const copy = mkdtempSync(join(tmpdir(), 'clarity-perf-'));
  cpSync(extension, copy, { recursive: true });
  writeFileSync(join(copy, 'content.js'), PROBE + readFileSync(join(copy, 'content.js'), 'utf8'));
  return copy;
}

async function heavy(build: string | null) {
  const extension = build && instrumented(build);
  const app = await launch(feed('') + '<div style="height:100vh"></div>', extension);
  const { page } = app;
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="sprite" style="height:0;overflow:hidden"></div>');
    const filler = Array.from({ length: 60 }, (_, i) => `<div><span dir="auto">line ${i} of some text</span></div>`).join('');
    let count = 0;
    let done = 0;
    let longestOwn = 0;
    // Registered after the content script's, so this runs once its pre-paint work is over.
    new MutationObserver(() => {
      if (done) longestOwn = Math.max(longestOwn, performance.now() - done);
      done = 0;
    }).observe(document, { subtree: true, childList: true });
    const tools = {
      mark: () => (done = performance.now()),
      prePaint: () => longestOwn,
      reset: () => ((longestOwn = 0), (tools.slowest = 0)),
      slowest: 0,
      seen: new Set<Element>(),
      add(total: number) {
        let batch = '';
        let labels = '';
        for (let j = 0; j < total; j++, count++) {
          const ad = count % 3 === 0;
          for (let hop = 0; hop < 13; hop++) {
            const inner = hop < 12 ? `<use xlink:href="#h${count}-${hop + 1}"></use>` : `<text>${ad ? 'Ad' : '2 h'}</text>`;
            labels += `<svg id="h${count}-${hop}">${inner}</svg>`;
          }
          batch += `<div class="post"${ad ? ' data-ad' : ''}><div>
            <div class="header"><div data-ad-rendering-role="profile_name"><h4><a href="/someone"><span>Someone</span></a></h4></div>
            <a href="/?x=${count}"><svg><use xlink:href="#h${count}-0"></use></svg></a><div aria-haspopup="menu"></div></div>
            <div data-ad-rendering-role="story_message">An ordinary message number ${count}</div>${filler}
            <div data-ad-rendering-role="like_button">Like</div></div></div>`;
        }
        document.getElementById('sprite')!.insertAdjacentHTML('beforeend', labels);
        const list = document.getElementById('feed')!;
        // Land the new posts on screen.
        window.scrollBy(0, list.getBoundingClientRect().bottom - innerHeight / 2);
        list.insertAdjacentHTML('beforeend', batch);
        tools.mark();
      },
    };
    Object.assign(window, { heavy: tools });
    new PerformanceObserver((list) => {
      for (const task of list.getEntries()) tools.slowest = Math.max(tools.slowest, task.duration);
    }).observe({ type: 'longtask' });
    // New ads that reached a frame.
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.cssText = 'position:fixed;bottom:0;height:1px;display:block';
    let width = 1;
    new ResizeObserver(() => {
      for (const ad of document.querySelectorAll('[data-fresh]')) {
        const { top, bottom, height } = ad.getBoundingClientRect();
        if (height > 0 && bottom > 0 && top < innerHeight) tools.seen.add(ad);
      }
    }).observe(probe);
    const tick = () => {
      probe.style.width = `${(width = 3 - width)}px`;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  type Tools = { slowest: number; seen: Set<Element>; add(total: number): void; mark(): void; prePaint(): number; reset(): void };
  for (let i = 0; i < 20; i++) {
    await page.evaluate(() => (window as unknown as { heavy: Tools }).heavy.add(50));
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(3000);

  const results: Record<string, number> = {};
  const phase = async (name: string, run: () => Promise<unknown>) => {
    await page.evaluate(() => {
      (window as unknown as { heavy: Tools }).heavy.reset();
      document.documentElement.dataset.engineReset = '1';
      delete document.documentElement.dataset.engineMax;
    });
    await run();
    await page.waitForTimeout(3000);
    const [task, own] = await page.evaluate(() => {
      const { slowest, prePaint } = (window as unknown as { heavy: Tools }).heavy;
      return [slowest, prePaint()];
    });
    results[name] = Math.round(task);
    results[`${name}PrePaint`] = Math.round(own);
    results[`${name}Engine`] = Math.round(Number(await page.evaluate(() => document.documentElement.dataset.engineMax ?? 0)));
  };
  const burst = () =>
    page.evaluate(() => {
      (window as unknown as { heavy: Tools }).heavy.add(30);
      Array.from(document.querySelectorAll('.post'))
        .slice(-30)
        .forEach((post) => post.hasAttribute('data-ad') && post.setAttribute('data-fresh', ''));
    });
  const setting = (word: string) => async () => {
    if (extension) await app.settings({ mutedWords: [word] });
  };
  const rediscover = () =>
    page.evaluate(() => {
      const list = document.getElementById('feed')!;
      const next = list.cloneNode(false) as Element;
      next.append(...Array.from(list.children));
      list.replaceWith(next);
      (window as unknown as { heavy: Tools }).heavy.mark();
    });

  await phase('setting', setting('zebra'));
  await phase('rediscover', rediscover);
  await phase('burst', burst);
  await phase('burstDuringWork', async () => {
    await setting('giraffe')();
    await burst();
  });
  const ads = await page.locator('.post[data-ad]').count();
  const hidden = await page.locator('.post[data-ad][data-clarity]').count();
  const freshPainted = await page.evaluate(() => (window as unknown as { heavy: Tools }).heavy.seen.size);
  await app.close();
  if (extension) rmSync(extension, { recursive: true, force: true });
  return { ...results, ads, hidden, freshPainted };
}

test('stays within a frame or so with 1000 retained posts', async () => {
  test.skip(!process.env.PERF, 'run with npm run test:perf');
  test.setTimeout(240_000);
  const builds = [['no extension', null], ['this branch', BUILD], ['compare', process.env.COMPARE]] as const;
  for (const [label, extension] of builds) {
    if (extension === undefined) continue;
    const result = await heavy(extension);
    process.stdout.write(`heavy ${label.padEnd(14)} ${JSON.stringify(result)}\n`);
    if (label !== 'this branch') continue;
    expect(result.hidden).toBe(result.ads);
    expect(result.freshPainted).toBe(0);
    for (const [name, took] of Object.entries(result)) {
      if (name.endsWith('Engine')) expect(took).toBeLessThan(50);
    }
  }
});
