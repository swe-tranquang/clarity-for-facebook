import { expect, test, type Page } from '@playwright/test';
import {
  chain,
  feed,
  friendSection,
  friendsPage,
  groupsFeed,
  hydratingShare,
  livePost,
  reel,
  reelsViewer,
  sharedAd,
  slot,
  sprite,
} from '../fixtures';
import { launch } from './extension';

const sprites = () => sprite(chain('a', 'Ad') + chain('b', '2 h'));
const child = (page: Page, index: number) => page.locator(`#feed > div:nth-child(${index})`);

test('1: a share drawn before its post hides nothing', async () => {
  const app = await launch(
    feed(livePost({ label: 'a' }) + hydratingShare(sharedAd) + hydratingShare(sharedAd, true) + livePost({ label: 'b', extra: sharedAd })) +
      sprites()
  );
  await expect(child(app.page, 1)).toBeHidden();
  for (const index of [2, 3, 4]) await expect(child(app.page, index)).toBeVisible();
  await app.close();
});

test('1: a shared public-group line does not hide a joined group post', async () => {
  const shared = `<div><span>Suggested post from a public group</span>${sharedAd.replace(slot('a'), slot('b'))}</div>`;
  const app = await launch(
    groupsFeed(livePost({ label: 'b', join: 'Join', group: true }) + livePost({ label: 'b', group: true, extra: shared })) + sprites(),
    undefined,
    '/groups/feed/'
  );
  await expect(child(app.page, 2)).toBeHidden();
  await expect(child(app.page, 3)).toBeVisible();
  await app.close();
});

test('2: a post already painted is not collapsed while being read', async () => {
  // Drawn first without its header, then the header arrives saying "Ad"; "replaced" swaps the author node too.
  const bare = '<div class="child" id="reading"><div><div><div data-ad-rendering-role="story_message">Reading this</div></div></div></div>';
  const replaced = livePost({ label: 'late' }).replace('<div class="child">', '<div class="child" id="replaced">');
  const app = await launch(feed(bare + replaced) + sprites());
  const { page } = app;
  const late = page.locator('#reading');
  const swapped = page.locator('#replaced');
  await page.waitForTimeout(800);
  await page.evaluate(
    ([post, labels]) => {
      const holder = document.createElement('div');
      holder.innerHTML = post;
      document.querySelector('#reading > div')!.innerHTML = holder.firstElementChild!.firstElementChild!.innerHTML;
      const name = document.querySelector('#replaced [data-ad-rendering-role="profile_name"]')!;
      name.replaceWith(name.cloneNode(true));
      document.getElementById('sprite')!.insertAdjacentHTML('beforeend', labels);
    },
    [livePost({ label: 'late' }), chain('late', 'Ad')]
  );
  await page.waitForTimeout(500);
  await expect(late).toBeVisible();
  await expect(swapped).toBeVisible();

  await app.settings({ mutedWords: ['unrelated'] });
  await page.waitForTimeout(500);
  await expect(late).toBeVisible();
  await expect(swapped).toBeVisible();

  // Asked for by the user, so it goes at once.
  await app.settings({ removeSponsored: false });
  await page.waitForTimeout(300);
  await app.settings({ removeSponsored: true });
  await expect(late).toBeHidden();
  await expect(swapped).toBeHidden();
  await app.close();
});

test('2: a node given to another post is judged as new', async () => {
  const app = await launch(feed(livePost({ label: 'b', author: 'A friend' })) + sprites());
  await app.page.waitForTimeout(800);
  await app.page.evaluate((markup) => {
    const holder = document.createElement('div');
    holder.innerHTML = markup;
    document.querySelector('#feed > div')!.innerHTML = holder.firstElementChild!.innerHTML;
  }, livePost({ label: 'a', author: 'A shop' }));
  await expect(child(app.page, 1)).toBeHidden();
  await app.close();
});

const viewer = (cards: string[], extra = '') =>
  `<style>[style*="scroll-snap"] { height: 600px } #feed > div { height: 600px; scroll-snap-align: start } video { width: 10px }</style>` +
  reelsViewer(cards.map((card, i) => card.replace('<div>', `<div id="reel${i}">`)).join('')).replace(
    /<\/div>$/,
    `${extra}</div>`
  );

test('4: "Watch this one" plays the reel on screen and nothing else', async () => {
  const app = await launch(viewer([reel(), reel(), reel()]) + '<video id="elsewhere"></video>', undefined, '/reel/1');
  const { page } = app;
  await page.locator('#reel1').evaluate((el) => el.scrollIntoView());
  await app.settings({ blockReelsPage: true });
  const notice = page.locator('[data-clarity-notice]');
  await expect(notice.getByRole('status')).toBeVisible();
  const videos = () => page.evaluate(() => Array.from(document.querySelectorAll('video'), (v) => `${v.paused}/${v.muted}`));
  expect(await videos()).toEqual(['true/true', 'true/true', 'true/true', 'true/false']);
  await notice.getByRole('button').click();
  expect(await videos()).toEqual(['true/false', 'false/false', 'true/false', 'true/false']);
  await app.close();
});

test('5: steps over hidden reels both ways, whatever the buttons are called', async () => {
  const buttons = '<div><div><div role="button" aria-label="Thẻ trước">up</div><div role="button" aria-label="Thẻ tiếp theo">down</div></div></div>';
  const cards = [reel(), reel({ side: 'Ad' }), reel({ side: 'Ad' }), reel(), reel()];
  const app = await launch(viewer(cards, buttons), undefined, '/reel/1');
  const { page } = app;
  await expect(page.locator('#reel2')).toBeHidden();
  // Stands in for Facebook: scrolls to the neighbouring card by position, hidden or not.
  await page.evaluate(() => {
    const list = Array.from(document.querySelectorAll<HTMLElement>('#feed > div'));
    const go = (step: number) => {
      const top = list[0].parentElement!.getBoundingClientRect().top;
      const index = list.findIndex((card) => card.getBoundingClientRect().bottom > top + 2);
      list[index + step]?.scrollIntoView();
    };
    const [up, down] = Array.from(document.querySelectorAll('[aria-label^="Thẻ"]'));
    up.addEventListener('click', () => go(-1));
    down.addEventListener('click', () => go(1));
    document.addEventListener('keydown', (event) => {
      event.preventDefault();
      go(event.key === 'ArrowUp' ? -1 : 1);
    });
  });
  const current = () =>
    page.evaluate(() => {
      const top = document.getElementById('feed')!.getBoundingClientRect().top;
      return Array.from(document.querySelectorAll('#feed > div')).find((c) => Math.abs(c.getBoundingClientRect().top - top) < 2)?.id;
    });
  const down = () => page.getByRole('button', { name: 'Thẻ tiếp theo' }).click();
  const up = () => page.getByRole('button', { name: 'Thẻ trước' }).click();
  for (const [press, expected] of [
    [down, 'reel3'],
    [down, 'reel4'],
    [up, 'reel3'],
    [up, 'reel0'],
    [() => page.keyboard.press('ArrowDown'), 'reel3'],
    [() => page.keyboard.press('ArrowUp'), 'reel0'],
  ] as const) {
    await press();
    await expect.poll(current).toBe(expected);
  }
  await app.close();
});

test('6: hides suggestions when there are no friend requests', async () => {
  const app = await launch(
    friendsPage(friendSection('suggestions', 'People you may know', '/friends/suggestions/', 'Add friend')),
    undefined,
    '/friends'
  );
  await expect(app.page.locator('#suggestions')).toBeHidden();
  await expect(app.page.locator('#birthdays')).toBeVisible();
  await app.close();
});

test('7: the popup adds and removes single words', async () => {
  const app = await launch();
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${new URL(app.worker!.url()).host}/popup.html`);
  const input = popup.locator('.muted input');
  await expect(input).toBeVisible();
  const stored = () =>
    app.worker!.evaluate(async () => (await (globalThis as any).chrome.storage.sync.get('clarity_settings')).clarity_settings?.mutedWords); // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const word of ['casino', 'betting']) {
    await input.fill(word);
    await input.press('Enter');
  }
  await expect.poll(stored).toEqual(['casino', 'betting']);
  await popup.locator('.chips li', { hasText: 'casino' }).getByRole('button').click();
  await expect.poll(stored).toEqual(['betting']);
  await app.close();
});
