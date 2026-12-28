import { expect, test } from '@playwright/test';

// The shortest paths to what the random sessions found, run in the mock Facebook.
const load = async () => ({
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  ...(await import('../monkey/repro.mjs')),
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  ...(await import('../monkey/run.mjs')),
});

test('no scripted repro comes back', async () => {
  test.setTimeout(240_000);
  const { REPROS, runAll } = await load();
  const results = await runAll(REPROS, { jobs: 2 });
  const found: string[] = [];
  for (const result of results) {
    for (const v of result.violations) {
      // Nothing tells a page drawn ahead of its address from the old one until the address changes.
      const inherent = result.name.startsWith('E-address-late') && v.rule === 'R1-visible' && v.frames <= 15;
      if (!v.rule.startsWith('info') && !inherent) found.push(`${result.name} ${v.key} ${v.frames}`);
    }
    found.push(...result.errors.map((error: string) => `${result.name} ${error}`));
  }
  expect(found).toEqual([]);
});
