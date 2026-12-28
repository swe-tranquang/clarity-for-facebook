import { expect, test } from '@playwright/test';
import { chain, feed, friendSection, friendsPage, livePost, reel, reelsViewer, sprite } from '../fixtures';
import { launch } from './extension';

const tall = (label: string, id: string) =>
  livePost({ label, message: id + '<br>'.repeat(15) }).replace('<div class="child">', `<div class="child" id="${id}">`);

test('late verdicts never move what is being read', async () => {
  const posts = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  // "two", "five" and "eight" are ads whose labels are drawn only later.
  const body = feed(posts.map((id) => tall(['two', 'five', 'eight'].includes(id) ? `late-${id}` : 'b', id)).join(''));
  const app = await launch(body + sprite(chain('b', '2 h')));
  const { page } = app;
  await page.waitForTimeout(800);
  const top = () => page.locator('#five').evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await page.locator('#five').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 100));
  await page.waitForTimeout(300);

  await page.evaluate(
    (html) => document.getElementById('sprite')!.insertAdjacentHTML('beforeend', html),
    ['two', 'five', 'eight'].map((id) => chain(`late-${id}`, 'Ad')).join('')
  );
  // Above and below the screen go at once; the one on screen stays put.
  await expect(page.locator('#two')).toBeHidden();
  await expect(page.locator('#eight')).toBeHidden();
  await expect(page.locator('#five')).toBeVisible();
  expect(await top()).toBe(100);

  const next = () => page.locator('#six').evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await page.evaluate(() => window.scrollBy(0, 900));
  await page.waitForTimeout(100);
  const after = await next();
  await expect(page.locator('#five')).toBeHidden();
  expect(Math.abs((await next()) - after)).toBeLessThanOrEqual(1);
  await app.close();
});

test('the feed is shown after 300 ms even if the settings never arrive', async () => {
  const app = await launch('', null);
  const { page } = app;
  const css = await import('node:fs').then((fs) => fs.readFileSync(`${process.env.DIST ?? 'dist'}/chrome/content.css`, 'utf8'));
  await page.setContent(`<html data-clarity-loading><style>${css}</style><div role="main">posts</div></html>`);
  await expect(page.locator('[role="main"]')).toHaveCSS('opacity', '0');
  await expect(page.locator('[role="main"]')).toHaveCSS('opacity', '1');
  await app.close();
});

test('takes Reels and friend links out of the bars without a gap', async () => {
  const link = (path: string) => `<li><span><a href="${path}" style="display:block;width:80px">x</a></span></li>`;
  const bar = `<div role="banner"><div role="navigation"><ul style="display:flex;margin:0;padding:0;list-style:none">
    ${link('/')}${link('/reel/')}${link('/marketplace/')}</ul></div></div>
    <div role="navigation"><a id="requests" href="/friends/requests/">r</a><a id="list" href="/friends/list/">l</a>
    <a id="friend" href="/reel/123/">a friend's reel</a></div>`;
  const app = await launch(bar);
  const { page } = app;
  const items = page.locator('[role="banner"] li');
  await expect(items.nth(1)).toBeHidden();
  const [first, third] = [await items.nth(0).boundingBox(), await items.nth(2).boundingBox()];
  expect(third!.x).toBe(first!.x + first!.width);
  await expect(page.locator('#friend')).toBeVisible();
  await expect(page.locator('#requests')).toBeVisible();
  await app.settings({ removeFriendRequests: true, removeReels: false });
  await expect(page.locator('#requests')).toBeHidden();
  await expect(page.locator('#list')).toBeVisible();
  await expect(items.nth(1)).toBeVisible();
  await app.close();
});

test('hides the suggestions section on /friends', async () => {
  const body = friendsPage(
    friendSection('requests', 'Friend requests', '/friends/requests/', 'Confirm') +
      friendSection('suggestions', 'People you may know', '/friends/suggestions/', 'Add friend')
  );
  const app = await launch(body, undefined, '/friends');
  await expect(app.page.locator('#suggestions')).toBeHidden();
  await expect(app.page.locator('#requests')).toBeVisible();
  await app.close();
});

const viewer = () =>
  `<style>[style*="scroll-snap"] { height: 600px } #feed > div { height: 600px; scroll-snap-align: start } video { width: 10px }</style>` +
  reelsViewer(
    [reel(), reel(), reel({ side: 'Ad' }), reel()]
      .map((card, i) => card.replace('<div>', `<div id="reel${i}">`))
      .join('')
  ).replace(/<\/div>$/, '<div><button aria-label="Previous Card">previous</button><button aria-label="Next Card">next</button></div></div>');

test('skips an ad reel without breaking snapping or the next button', async () => {
  const app = await launch(viewer(), undefined, '/reel/1');
  const { page } = app;
  await expect(page.locator('#reel2')).toBeHidden();
  // Stands in for Facebook's button: it scrolls to the card at the next position, hidden or not.
  await page.evaluate(() => {
    let index = 0;
    document.querySelector('[aria-label="Next Card"]')!.addEventListener('click', () => document.getElementById(`reel${++index}`)!.scrollIntoView());
  });
  const current = () =>
    page.evaluate(() => Array.from(document.querySelectorAll('#feed > div')).find((c) => Math.abs(c.getBoundingClientRect().top - c.parentElement!.getBoundingClientRect().top) < 2)?.id);
  for (const expected of ['reel1', 'reel3']) {
    await page.getByRole('button', { name: 'Next Card' }).click();
    await expect.poll(current).toBe(expected);
  }
  await app.close();
});

test('covers the Reels viewer when it is blocked', async () => {
  const app = await launch(viewer(), undefined, '/reel/1');
  const { page } = app;
  await page.waitForTimeout(500);
  await app.settings({ blockReelsPage: true });
  const notice = page.locator('[data-clarity-notice]');
  await expect(notice.getByRole('status')).toBeVisible();
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('video'), (v) => v.muted && v.paused))).not.toContain(false);
  await notice.getByRole('button').click();
  await expect(notice).toHaveCount(0);
  await app.close();
});
