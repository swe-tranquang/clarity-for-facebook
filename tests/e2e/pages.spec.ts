import { expect, test, type Page } from '@playwright/test';
import { chain, livePost, reel, sprite } from '../fixtures';
import { launch, type Harness } from './extension';

// As measured live: the address changes first and the new page is drawn up to a second later. The old
// page stays, first in the document, with no height inside an aria-hidden box, and may be removed later.
const suggested = livePost({ label: 't', follow: 'Follow' });
const home = `<div role="main" id="home"><div><h3>Feed posts</h3><div id="list">${livePost({ label: 't' })}${suggested}</div></div></div>`;
const viewer = (id: string) =>
  `<div role="main" id="${id}"><div style="height:600px;overflow-y:scroll;scroll-snap-type:y mandatory">${[
    reel(),
    reel(),
    reel({ side: 'Ad', caption: 'long '.repeat(40) }),
    reel(),
  ]
    .map((card) => card.replace('<div>', '<div style="height:600px;scroll-snap-align:start">'))
    .join('')}</div></div>`;
const friends = `<div role="main" id="friends"><div><div id="column"><div id="suggestions"><div><h2>People you may know</h2><a href="/friends/suggestions/">All</a></div>
  <div><div role="button">Add</div><div role="button">Remove</div></div></div></div></div></div>`;

let app: Harness;
test.afterEach(async () => {
  await app.close();
});

async function open(first: string, path: string): Promise<Page> {
  app = await launch(`<div id="app"><div>${first}</div></div>${sprite(chain('t', '2 h'))}`, undefined, path);
  await app.page.waitForTimeout(400);
  return app.page;
}

const go = (page: Page, path: string, html: string, delay = 600) =>
  page.evaluate(
    ([to, markup, wait]) => {
      history.pushState({}, '', to);
      setTimeout(() => {
        for (const old of Array.from(document.querySelectorAll<HTMLElement>('#app > div'))) {
          old.setAttribute('aria-hidden', 'true');
          old.style.cssText = 'height:0;overflow:hidden';
        }
        document.getElementById('app')!.insertAdjacentHTML('beforeend', `<div>${markup}</div>`);
      }, Number(wait));
    },
    [path, html, String(delay)] as const
  );

const ad = (page: Page, id: string) => page.locator(`#${id} [style*="scroll-snap-type"] > div`).nth(2);
const hiddenPost = (page: Page) => page.locator('#list > .child').nth(1);

for (const [from, first, path] of [
  ['home', home, '/'],
  ['friends', friends, '/friends'],
] as const) {
  test(`reel ads are found when arriving from ${from}, with the old page kept and then removed`, async () => {
    const page = await open(first, path);
    await go(page, '/reel/1', viewer('reels'));
    await page.waitForTimeout(200);
    // Still on screen under the Reels address.
    const old = from === 'home' ? hiddenPost(page) : page.locator('#suggestions');
    await expect(old).toHaveAttribute('data-clarity', '');
    await expect(ad(page, 'reels')).toHaveAttribute('data-clarity', '');
    await expect(old).toHaveAttribute('data-clarity', '');
    await page.evaluate(() => document.querySelector('#app > div')!.remove());
    await expect(ad(page, 'reels')).toHaveAttribute('data-clarity', '');
  });
}

test('blocked reels are silent although an earlier page comes first', async () => {
  const page = await open(home, '/');
  await app.settings({ blockReelsPage: true });
  await go(page, '/reel/1', viewer('reels'));
  await expect(page.locator('[data-clarity-notice]')).toHaveCount(1);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('#reels video'), (video) => (video as HTMLVideoElement).muted))).toEqual([true, true, true, true]);
});

test('home built afresh after reels is filtered at once', async () => {
  const page = await open(viewer('reels'), '/reel/1');
  await page.evaluate(() => document.querySelector('#app > div')!.setAttribute('id', 'gone'));
  await go(page, '/', home.replace('id="list"', 'id="list" data-new'), 300);
  await page.waitForTimeout(450);
  await expect(hiddenPost(page)).toHaveAttribute('data-clarity', '');
});

test('a kept feed redrawn while away keeps its verdicts', async () => {
  const page = await open(home, '/');
  await go(page, '/groups/feed/', '<div role="main"><div role="feed"><div><span>Recent activity</span></div></div></div>', 100);
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    document.querySelectorAll('#home [data-ad-rendering-role="profile_name"]').forEach((name) => name.replaceWith(name.cloneNode(true)));
  });
  await page.waitForTimeout(300);
  await expect(hiddenPost(page)).toHaveAttribute('data-clarity', '');
});
