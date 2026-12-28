// Breaks one rule at a time in a throwaway copy and reports which layer notices, if any.
//   node tests/monkey/mutate.mjs <empty dir> [name filter]
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUTANTS } from './mutants.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, process.env.REPO ?? '../..');
const work = resolve(process.argv[2]);
const only = process.argv[3] ?? '';

mkdirSync(work, { recursive: true });
for (const name of ['src', 'tests', 'manifests', 'package.json', 'webpack.config.js', 'tsconfig.json', 'vitest.config.ts', 'playwright.config.ts', 'postcss.config.js']) {
  cpSync(resolve(repo, name), resolve(work, name), { recursive: true });
}
if (!existsSync(resolve(work, 'node_modules'))) symlinkSync(resolve(repo, 'node_modules'), resolve(work, 'node_modules'));

// A mutant may leave something unused; that is not what is being tested.
const config = resolve(work, 'webpack.config.js');
writeFileSync(config, readFileSync(config, 'utf8').replace('transpileOnly: isDevelopment', 'transpileOnly: true'));

const waitForPerf = () => {
  for (;;) {
    try {
      execFileSync('pgrep', ['-f', 'playwright[ ]test.*perf'], { stdio: 'ignore' });
    } catch {
      return;
    }
    execFileSync('sleep', ['5']);
  }
};
const run = (cmd, args, env = {}) =>
  spawnSync(cmd, args, { cwd: work, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 1 << 26, timeout: 900_000 });

const build = () => run('npx', ['webpack', '--mode', 'production'], { TARGET_BROWSER: 'chrome' }).status === 0;
const unit = () => run('npx', ['vitest', 'run']).status === 0;
const E2E = ['filtering', 'flicker', 'journeys', 'reels', 'review3', 'round5', 'surfaces'].filter((n) => existsSync(resolve(work, `tests/e2e/${n}.spec.ts`)));
function e2eFailures() {
  waitForPerf();
  const { stdout } = run('npx', ['playwright', 'test', ...E2E.map((n) => `e2e/${n}.spec`), '--workers=3', '--reporter=line', '--output=node_modules/.cache/qa-mutant'], { DIST: resolve(work, 'dist') });
  // A long title leaves no room for the reporter's rule after it.
  return [...new Set([...stdout.matchAll(/^\s+\d+\) (.*?)(?: ─+)?\s*$/gm)].map((m) => m[1].replace(/:\d+:\d+/, '')))];
}
function monkeyKeys(args) {
  const out = resolve(work, 'monkey.json');
  rmSync(out, { force: true });
  run('node', [resolve(here, 'run.mjs'), ...args, `--out=${out}`], { DIST: resolve(work, 'dist') });
  const keys = {};
  for (const r of JSON.parse(readFileSync(out, 'utf8'))) {
    for (const v of r.violations) if (!v.rule.startsWith('info')) keys[v.key] = (keys[v.key] ?? 0) + 1;
  }
  return keys;
}
const JOURNEYS = ['--journeys'];
const RANDOM = ['--from=9001', '--count=45'];

if (!build()) throw new Error('the unmutated copy does not build');
const base = { e2e: e2eFailures(), journeys: monkeyKeys(JOURNEYS), random: monkeyKeys(RANDOM), unit: unit() };
console.log('baseline', JSON.stringify(base));
// Anything the unmutated build never does, or does far more often, counts as noticed.
const worse = (now, before) => Object.keys(now).filter((key) => now[key] > (before[key] ?? 0) * 2 + 1);

const results = [];
for (const [name, file, from, to] of MUTANTS.filter(([n]) => only.split('|').some((part) => n.includes(part)))) {
  const path = resolve(work, file);
  const original = readFileSync(resolve(repo, file), 'utf8');
  const found = typeof from === 'string' ? original.includes(from) : from.test(original);
  let verdict;
  if (!found) verdict = 'NOT APPLIED (code changed)';
  else {
    writeFileSync(path, original.replace(from, () => to));
    if (!build()) verdict = 'does not build';
    else {
      const units = unit();
      const monkey = worse(monkeyKeys(JOURNEYS), base.journeys);
      const caught = [];
      if (base.unit && !units) caught.push('unit');
      if (monkey.length) caught.push(`journeys (${monkey.slice(0, 3).join(' ; ')})`);
      if (!caught.length) {
        const fails = e2eFailures().filter((t) => !base.e2e.includes(t));
        if (fails.length) caught.push(`e2e (${fails[0]})`);
      }
      if (!caught.length) {
        const extra = worse(monkeyKeys(RANDOM), base.random);
        if (extra.length) caught.push(`random (${extra.slice(0, 3).join(' ; ')})`);
      }
      verdict = caught.length ? `caught by ${caught.join(', ')}` : 'SURVIVED';
    }
    writeFileSync(path, original);
  }
  results.push([name, verdict]);
  console.log(`${name}: ${verdict}`);
}
console.log(`${results.filter(([, v]) => v === 'SURVIVED').length} of ${results.length} survived`);
