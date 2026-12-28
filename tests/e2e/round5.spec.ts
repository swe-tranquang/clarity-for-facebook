import { expect, test } from '@playwright/test';
import { chain, feed, livePost, sprite } from '../fixtures';
import { launch, type Harness } from './extension';

let app: Harness;
test.afterEach(async () => {
  await app.close();
});

test('takes Meta AI shortcuts out of the menus when asked, leaving no gap', async () => {
  const out = (target: string) => `https://l.facebook.com/l.php?u=${encodeURIComponent(target)}&h=x`;
  const item = (id: string, href: string) => `<li id="${id}"><a href="${href}">x</a></li>`;
  app = await launch(`<div role="navigation"><ul>
    ${item('ai', out('https://www.meta.ai/?utm=1'))}${item('plain', 'https://meta.ai/')}
    ${item('other', out('https://example.com/?from=meta.ai'))}${item('look', out('https://meta.ai.example.com/'))}
  </ul></div><div role="main"><a id="post" href="${out('https://www.meta.ai/')}">in a post</a></div>`);
  const { page } = app;
  await page.waitForTimeout(500);
  await expect(page.locator('#ai')).toBeVisible();
  await app.settings({ hideMetaAI: true });
  await expect(page.locator('#ai')).toBeHidden();
  await expect(page.locator('#plain')).toBeHidden();
  for (const id of ['#other', '#look', '#post']) await expect(page.locator(id)).toBeVisible();
  expect(await app.counts()).toEqual({});
});

const wrapped = `https://l.facebook.com/l.php?u=${encodeURIComponent('https://example.com/page?a=1&fbclid=zz')}&h=x`;
const links = `<div role="main"><a id="out" href="${wrapped}" target="_blank">out</a><a id="in" href="/alex?fbclid=zz">in</a></div>`;

/** Facebook swaps its redirect back in from delegated handlers. */
const meddle = () => {
  for (const type of ['mousedown', 'click', 'auxclick', 'contextmenu']) {
    document.addEventListener(type, (event) => (event.target as Element).closest('a')?.setAttribute('href', 'https://l.facebook.com/l.php?u=swapped'), true);
  }
};

for (const [name, button] of [['left click', 'left'], ['middle click', 'middle'], ['context menu', 'right']] as const) {
  test(`opens an outgoing link directly on ${name}`, async () => {
    app = await launch(links);
    const { page } = app;
    await app.settings({ cleanLinks: true });
    await page.waitForTimeout(500);
    await page.evaluate(meddle);
    const popup = button === 'right' ? null : app.context.waitForEvent('page');
    await page.locator('#out').click({ button });
    await expect(page.locator('#out')).toHaveAttribute('href', 'https://example.com/page?a=1');
    if (popup) await expect.poll(async () => (await popup).url()).not.toContain('l.facebook.com');
    await expect(page.locator('#in')).toHaveAttribute('href', '/alex?fbclid=zz');
  });
}

test('leaves links alone unless asked', async () => {
  app = await launch(links);
  await app.page.waitForTimeout(500);
  await app.page.locator('#out').click({ button: 'right' });
  await expect(app.page.locator('#out')).toHaveAttribute('href', wrapped);
});

const posts = feed(livePost({ label: 'ad' }) + livePost({ label: 'ad' }) + livePost({ label: 'time' })) +
  sprite(chain('ad', 'Ad') + chain('time', '2 h'));
const stats = () =>
  app.worker!.evaluate(async () => {
    const { tabs } = (globalThis as any).chrome; // eslint-disable-line @typescript-eslint/no-explicit-any
    const all = await tabs.query({ url: '*://www.facebook.com/*' });
    return tabs.sendMessage(all[all.length - 1].id, { type: 'GET_STATS' });
  });
const stored = () =>
  app.worker!.evaluate(async () => (await (globalThis as any).chrome.storage.local.get('clarity_total')).clarity_total); // eslint-disable-line @typescript-eslint/no-explicit-any

test('counts each hidden unit once, across tabs, and keeps only a number and a date', async () => {
  app = await launch(posts);
  const second = await app.context.newPage();
  await second.goto('https://www.facebook.com/');
  await expect.poll(async () => (await stats()).allTime).toBe(2);
  // Judged again: still the same two units.
  await app.settings({ removeSponsored: false });
  await app.settings({ removeSponsored: true });
  await second.waitForTimeout(500);
  expect(await stats()).toMatchObject({ allTime: 2, languageSupported: true });

  // Leaving a page saves what it counted.
  await app.page.goto('https://www.facebook.com/');
  await second.reload();
  await expect.poll(async () => (await stored())?.count).toBe(4);
  expect(Object.keys(await stored()).sort()).toEqual(['count', 'done', 'resetAt', 'since']);
  await expect.poll(async () => (await stats()).allTime).toBeGreaterThanOrEqual(4);
});
