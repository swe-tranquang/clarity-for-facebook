// Random sessions and scripted journeys against the built extension in the mock Facebook.
//   node tests/monkey/run.mjs --from=1 --count=60        random sessions
//   node tests/monkey/run.mjs --journeys                 the scripted ones
//   node tests/monkey/run.mjs --seed=17 --verbose        replay one
// Address first, drawing later, unless --order=domLate (drawn first), url or dom.
// --jobs=3  --actions=40  --seconds=55 (stop starting new sessions)  --out=file.json  DIST=<build dir>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { JOURNEYS } from './journeys.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const extension = resolve(here, '../..', process.env.DIST ?? 'dist', 'chrome');
const mock = readFileSync(resolve(here, 'mock.js'), 'utf8');

const DEFAULTS = {
  cleanMode: true, removeStories: true, removeReels: true, removeSponsored: true, removeSuggested: true,
  removePeopleYouMayKnow: true, removeGroupSuggestions: true, removeMarketplace: true, removeSearchAds: true,
  removeRightColumnAds: true, removeUnjoinedGroups: true, removeFriendRequests: false, blockReelsPage: false,
  hideMetaAI: false, cleanLinks: false, revealHidden: false, mutedWords: ['zzqx'], lastUpdated: 0,
};
const TOGGLES = ['removeSponsored', 'removeSuggested', 'removeUnjoinedGroups', 'removeReels', 'removeStories', 'removeFriendRequests', 'removePeopleYouMayKnow', 'removeRightColumnAds', 'hideMetaAI', 'cleanLinks', 'blockReelsPage', 'revealHidden'];
const WEIGHTS = {
  scroll: 26, jump: 3, bottom: 5, load: 6, wait: 4,
  photo: 5, post: 4, story: 2, close: 8, back: 5, forward: 2,
  home: 6, groups: 4, friends: 3, friendRequests: 1, marketplace: 1, search: 2, groupPage: 2, profile: 1, reels: 4, reelNext: 14,
  reuse: 2, requery: 2, virtualise: 3, header: 3, expand: 2, like: 2, sprite: 1, menu: 1,
  click: 2, resize: 1, toggle: 2, master: 1,
};

export function prng(seed) {
  let state = (seed * 2654435761) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function scenario(seed) {
  const rand = prng(seed);
  const lang = rand() < 0.8 ? 'en' : rand() < 0.5 ? 'vi' : 'xx';
  const start = rand() < 0.65 ? '/' : ['/groups/feed/', '/friends', '/reel/1001/', '/search/top/?q=x'][Math.floor(rand() * 4)];
  const config = {
    seed, lang, lateRate: rand() < 0.5 ? 0 : 0.15, order: (rand(), args.order ?? 'urlFirst'), ariaHidden: rand() < 0.5,
    keepHome: rand() < 0.5, firstReelAd: rand() < 0.2,
  };
  const total = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  const steps = Array.from({ length: Number(args.actions ?? 40) }, () => {
    let at = rand() * total;
    const type = Object.keys(WEIGHTS).find((key) => (at -= WEIGHTS[key]) < 0);
    return [type, rand(), Math.floor(rand() * rand() * 260)];
  });
  return { seed, start, config, steps };
}

const html = (config) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>mock</title><style>body{margin:0;font:14px sans-serif}</style></head><body><script>window.__config=${JSON.stringify(config)}</script><script src="/__mock.js"></script></body></html>`;

/** Waits out the engineer's timing runs, which other browsers would disturb. */
export async function yieldToPerf() {
  for (;;) {
    try {
      execFileSync('pgrep', ['-f', 'playwright[ ]test.*perf'], { stdio: 'ignore' });
    } catch {
      return;
    }
    await new Promise((done) => setTimeout(done, 5000));
  }
}

export async function openBrowser() {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: ['--mute-audio', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const browser = { context, worker, config: null };
  await context.route(/^https?:/, (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'www.facebook.com') return route.abort();
    if (url.pathname === '/__mock.js') return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: mock });
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html(browser.config) });
  });
  return browser;
}

const store = (worker, value) => worker.evaluate((next) => globalThis.chrome.storage.sync.set({ clarity_settings: next }), value);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function session(browser, { seed, start, config, steps, settings: initial }) {
  let settings = { ...DEFAULTS, ...initial };
  browser.config = { ...config, settings };
  await store(browser.worker, settings);
  const page = await browser.context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => args.debug && message.text().startsWith('DBG') && console.log(browser.config.seed, message.text()));
  page.on('console', (message) => message.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(message.text()) && errors.push(message.text()));
  const trace = [];
  try {
    await page.goto(`https://www.facebook.com${start}`);
    await page.waitForFunction(() => window.mock);
    await sleep(500);
    const change = async (patch) => {
      settings = { ...settings, ...patch };
      await page.evaluate(() => window.mock.changing(2000));
      await store(browser.worker, settings);
      await page.evaluate((next) => {
        window.mock.settings(next);
        window.mock.changing(250);
      }, settings);
      await sleep(320);
    };
    for (const [type, x, pause] of steps) {
      trace.push(type === 'set' ? `set ${JSON.stringify(x)}` : type);
      if (['wheel', 'key', 'reelButton', 'click', 'resize', 'toggle', 'master', 'set'].includes(type)) await page.evaluate((t) => window.mock.input(t), type);
      if (type === 'set') await change(x);
      else if (type === 'toggle') {
        const key = TOGGLES[Math.floor(x * TOGGLES.length)];
        await change({ [key]: !settings[key] });
        trace[trace.length - 1] = `toggle ${key}=${settings[key]}`;
      } else if (type === 'master') {
        await change({ cleanMode: false });
        await sleep(120);
        await change({ cleanMode: true });
      } else if (type === 'resize') {
        await page.evaluate(() => window.mock.changing(100));
        await page.setViewportSize({ width: 1280 + Math.floor(x * 300), height: 800 + Math.floor(((x * 7) % 1) * 250) });
      } else if (type === 'click') {
        const target = await page.evaluate(() => window.mock.likeTarget());
        if (target && !target.reachable) await page.evaluate(() => window.mock.note('R4-button-covered', { kind: 'like' }));
        if (target) await page.mouse.click(target.x, target.y);
      } else if (type === 'wheel') {
        await page.mouse.move(500, 400);
        await page.mouse.wheel(0, x);
      } else if (type === 'key') {
        await page.keyboard.press(x);
      } else if (type === 'reelButton') {
        await page.getByRole('button', { name: x }).click({ timeout: 1000 }).catch(() => undefined);
      } else await page.evaluate(([t, v]) => window.mock.act(t, v), [type, x]);
      await sleep(pause);
    }
    await sleep(700);
    const result = await page.evaluate(() => window.mock.result());
    return { seed, start, config, trace, errors, ...result };
  } finally {
    await page.close();
  }
}

export async function runAll(scenarios, { jobs = 3, seconds = Infinity, onResult = () => {} } = {}) {
  const queue = [...scenarios];
  const results = [];
  const started = Date.now();
  await yieldToPerf();
  const browsers = await Promise.all(Array.from({ length: Math.min(jobs, 3, queue.length) }, openBrowser));
  await Promise.all(
    browsers.map(async (browser) => {
      while (queue.length && Date.now() - started < seconds * 1000) {
        await yieldToPerf();
        const next = queue.shift();
        try {
          const result = await session(browser, next);
          result.name = next.name;
          results.push(result);
          onResult(result);
        } catch (error) {
          results.push({ seed: next.seed, name: next.name, violations: [], errors: [`harness: ${error.message}`], trace: [] });
        }
      }
      await browser.context.close();
    })
  );
  return results;
}

export function summarize(results) {
  const found = new Map();
  for (const result of results) {
    for (const v of result.violations) {
      let entry = found.get(v.key);
      if (!entry) found.set(v.key, (entry = { key: v.key, sessions: [], contexts: {}, maxFrames: 0, example: null }));
      const id = result.name ?? result.seed;
      entry.sessions.push(id);
      entry.contexts[v.context] = (entry.contexts[v.context] ?? 0) + 1;
      entry.maxFrames = Math.max(entry.maxFrames, v.frames);
      if (!entry.example || v.action < entry.example.action) entry.example = { id, start: result.start, config: result.config, ...v, trace: result.trace.slice(0, v.action + 1) };
    }
    for (const message of new Set(result.errors)) {
      const key = `error|${message.slice(0, 100)}`;
      if (!found.has(key)) found.set(key, { key, sessions: [], contexts: {}, maxFrames: 0, example: { id: result.name ?? result.seed } });
      found.get(key).sessions.push(result.name ?? result.seed);
    }
  }
  return [...found.values()].sort((a, b) => b.sessions.length - a.sessions.length);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const from = Number(args.from ?? 1);
  const scenarios = args.journeys
    ? JOURNEYS.filter((j) => !args.only || j.name.includes(args.only))
    : args.seeds
      ? String(args.seeds).split(',').map((s) => scenario(Number(s)))
      : args.seed
      ? [scenario(Number(args.seed))]
      : Array.from({ length: Number(args.count ?? 30) }, (_, i) => scenario(from + i));
  const began = Date.now();
  const results = await runAll(scenarios, { jobs: Number(args.jobs ?? 3), seconds: Number(args.seconds ?? Infinity) });
  const summary = summarize(results);
  const clean = results.filter((r) => r.violations.every((v) => v.rule.startsWith('info')) && !r.errors.length).length;
  if (args.out) writeFileSync(args.out, JSON.stringify(results.map(({ config, ...r }) => ({ ...r, config }))));
  console.log(`${results.length} sessions, ${results.reduce((n, r) => n + r.trace.length, 0)} actions, ${clean} clean, ${Math.round((Date.now() - began) / 1000)}s, last seed ${Math.max(0, ...results.map((r) => r.seed ?? 0))}`);
  for (const s of summary) {
    console.log(`${String(s.sessions.length).padStart(4)}  ${s.key}  frames<=${s.maxFrames}  e.g. ${s.sessions.slice(0, 4).join(',')}  ${JSON.stringify(s.contexts)}`);
    if (args.verbose && s.example) console.log(JSON.stringify(s.example));
  }
  process.exit(summary.some((s) => !s.key.startsWith('info')) ? 1 : 0);
}
