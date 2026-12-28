// The shortest path to each failure the random runs found. `node tests/monkey/repro.mjs [name]`
import { fileURLToPath } from 'node:url';
import { runAll } from './run.mjs';

const step = (type, x = 0.5, pause = 700) => [type, x, pause];
const config = { seed: 7, lang: 'en', lateRate: 0, order: 'url', ariaHidden: true, keepHome: true, firstReelAd: false };
const repro = (name, steps, more = {}) => ({ name, seed: 0, start: more.start ?? '/', config: { ...config, ...more.config }, steps });
const next = Array.from({ length: 10 }, () => step('reelButton', 'Next Card', 900));
const offOn = [step('set', { cleanMode: false }, 300), step('set', { cleanMode: true }, 400), step('close', 0.5, 900)];

export const REPROS = [
  repro('A-refresh-finishes-after-leaving', [step('home', 0.5, 0), step('groups', 0.5, 900), step('back', 0.5, 900)]),
  repro('A-kept-feed-redrawn-while-away', [step('groups'), step('hiddenHeaders'), step('back', 0.5, 900)]),
  repro('B-reels-after-home', [step('reels', 0.5, 900), ...next]),
  repro('B-reels-after-friends', [step('reels', 0.5, 900), ...next], { start: '/friends' }),
  repro('B-reels-blocked-after-home', [step('set', { blockReelsPage: true }, 300), step('reels', 0.5, 2000)]),
  repro('B-reels-after-friends-2', [step('reels', 0.5, 900), ...next], { start: '/friends', config: { seed: 3 } }),
  repro('F-blank-1', [step('load'), step('scroll', 0.9), step('marketplace', 0.5, 900), step('photo', 0.5, 900)], { config: { order: 'urlFirst' } }),
  repro('F-blank-2', [step('load'), step('scroll', 0.9), step('marketplace', 0.5, 900), step('back', 0.5, 900), step('friends', 0.5, 900)], { config: { order: 'urlFirst', seed: 650 } }),
  repro('G-module-drawn-into-a-read-post', Array.from({ length: 14 }, (_, i) => step('reuse', (i * 0.07) % 0.5, 250))),
  repro('C-master-off-on-under-photo-friends', [step('photo'), ...offOn], { start: '/friends' }),
  repro('C-master-off-on-under-photo-marketplace', [step('marketplace'), step('photo'), ...offOn]),
  repro('D-unknown-language-home-after-groups', [step('home', 0.5, 1500)], { start: '/groups/feed/', config: { lang: 'xx' } }),
  repro('E-address-late-friends', [step('friends', 0.5, 1500)], { config: { order: 'domLate' } }),
  repro('E-address-late-marketplace', [step('marketplace', 0.5, 1500)], { config: { order: 'domLate' } }),
  repro('E-address-late-groups', [step('groups', 0.5, 1500)], { config: { order: 'domLate' } }),
  repro('E-address-late-profile', [step('profile', 0.5, 900), step('load', 0.5, 900)], { config: { order: 'domLate' } }),
  repro('F-address-early-marketplace', [step('marketplace', 0.5, 1200), step('back', 0.5, 900), step('marketplace', 0.5, 1200)], { config: { order: 'urlFirst' } }),
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv[2] ?? '';
  const results = await runAll(REPROS.filter((r) => r.name.includes(only)), { jobs: 3 });
  for (const r of results.sort((a, b) => a.name.localeCompare(b.name))) {
    const found = r.violations.filter((v) => !v.rule.startsWith('info'));
    console.log(r.name, found.length ? found.map((v) => `${v.key} frames=${v.frames}`).join(' ; ') : 'ok', r.errors.join(' '));
  }
}
