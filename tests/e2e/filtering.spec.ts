import { expect, test } from '@playwright/test';
import { LANGUAGES } from '../../src/constants/labels';
import { feed, groupCarousel, peopleYouMayKnow, post, reels, skeleton, stories } from '../fixtures';
import { launch, type Harness } from './extension';

let app: Harness;
const fold = '<div style="height: 2000px"></div>';

test.afterEach(async () => {
  await app?.close();
});

const child = (index: number) => app.page.locator(`#feed > div:nth-child(${index})`);
const hidden = async (index: number, reason: string) => {
  await expect(child(index)).toHaveAttribute('data-clarity', '');
  await expect.poll(() => app.counts()).toHaveProperty(reason);
};
const shown = async (index: number) => {
  await expect(child(index)).toBeVisible();
  await expect(child(index)).not.toHaveAttribute('data-clarity');
};

const replace = (index: number, html: string) =>
  app.page.evaluate(
    ([position, markup]) => {
      const holder = document.createElement('div');
      holder.innerHTML = markup as string;
      document.querySelector(`#feed > div:nth-child(${position})`)!.innerHTML = holder.firstElementChild!.innerHTML;
    },
    [index, html] as const
  );

test('hides an ad that fills a loading skeleton, then releases a recycled node', async () => {
  app = await launch(feed(skeleton() + post()));
  await shown(2);
  await app.page.waitForTimeout(400);
  await replace(1, post({ meta: 'Sponsored' }));
  await hidden(1, 'removeSponsored');
  await expect(child(1)).toBeHidden();
  await replace(1, post({ author: 'A friend' }));
  await shown(1);
});

test('catches a label that appears late', async () => {
  // Below the fold: a late verdict on screen waits (see surfaces.spec.ts).
  app = await launch(fold + feed(post({ labelledBy: 'late' }) + post()));
  await app.page.waitForTimeout(400);
  await shown(1);
  await app.page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div hidden><span id="late">Sponsored</span></div>'));
  await hidden(1, 'removeSponsored');
  await shown(2);
});

test('reads a scrambled label through stylesheet rules', async () => {
  const letters = 'Sponsored'.split('').map((letter) => `<b>${letter}</b><b class="decoy">z</b>`).join('');
  const css = '<style>.decoy { display: none } .label { display: flex }</style>';
  app = await launch(css + feed(post({ metaHtml: `<span class="label">${letters}</span>` }) + post()));
  await hidden(1, 'removeSponsored');
  await shown(2);
});

test('keeps friends and groups', async () => {
  app = await launch(feed(post({ message: 'Sponsored' }) + post({ follow: 'Follow', group: true }) + post({ follow: 'Follow' })));
  await hidden(3, 'removeSuggested');
  await shown(1);
  await shown(2);
});

test('hides modules and stories', async () => {
  app = await launch(stories() + feed(peopleYouMayKnow() + reels() + groupCarousel() + post()));
  await hidden(1, 'removePeopleYouMayKnow');
  await hidden(2, 'removeReels');
  await hidden(3, 'removeGroupSuggestions');
  await shown(4);
  await expect(app.page.locator('#stories')).toBeHidden();
});

test('applies toggles, reveal and master off without a reload', async () => {
  app = await launch(feed(post({ meta: 'Sponsored' }) + post({ message: 'Crème brûlée night' }) + post()));
  await hidden(1, 'removeSponsored');
  await app.page.evaluate(() => ((window as unknown as { loaded: boolean }).loaded = true));

  await app.settings({ removeSponsored: false, mutedWords: ['creme'] });
  await shown(1);
  await hidden(2, 'mutedWord');

  await app.settings({ revealHidden: true, mutedWords: ['creme'] });
  await expect(child(1)).toBeVisible();
  await expect(child(1)).toHaveCSS('opacity', '0.45');
  await expect(child(1)).toHaveCSS('outline-style', 'dashed');

  await app.settings({ cleanMode: false, mutedWords: ['creme'] });
  await expect(app.page.locator('[data-clarity]')).toHaveCount(0);
  await expect(child(1)).toHaveCSS('opacity', '1');
  await expect.poll(() => app.worker!.evaluate(() => (globalThis as any).chrome.action.getBadgeText({}))).toBe('OFF'); // eslint-disable-line @typescript-eslint/no-explicit-any

  await app.settings({ cleanMode: true });
  await hidden(1, 'removeSponsored');
  expect(await app.page.evaluate(() => (window as unknown as { loaded: boolean }).loaded)).toBe(true);
});

test('answers the popup with counts', async () => {
  app = await launch(feed(post({ meta: 'Sponsored' }) + post({ meta: 'Sponsored' }) + post({ follow: 'Follow' }) + post()));
  await hidden(3, 'removeSuggested');
  const stats = await app.worker!.evaluate(async () => {
    const { tabs } = (globalThis as any).chrome; // eslint-disable-line @typescript-eslint/no-explicit-any
    const [tab] = await tabs.query({ url: '*://www.facebook.com/*' });
    return tabs.sendMessage(tab.id, { type: 'GET_STATS' });
  });
  expect(stats).toEqual({
    counts: { removeSponsored: 2, removeSuggested: 1 },
    total: 3,
    feedFound: true,
    allTime: 3,
    since: expect.any(Number),
    languageSupported: true,
  });
});

test('survives single-page navigation and feed replacement', async () => {
  app = await launch(feed(post()));
  await app.page.evaluate((markup) => {
    history.pushState({}, '', '/search/top/');
    document.body.innerHTML = markup;
  }, feed(post({ meta: 'Sponsored' }) + post()));
  await hidden(1, 'removeSearchAds');
  await app.page.evaluate((markup) => {
    history.pushState({}, '', '/');
    document.body.innerHTML = markup;
  }, feed(post() + post({ meta: 'Sponsored' })));
  await hidden(2, 'removeSponsored');
  await shown(1);
});

test('matches several languages', async () => {
  const words = Object.values(LANGUAGES).flatMap((language) => language.sponsored);
  app = await launch(feed(words.map((meta) => post({ meta })).join('') + post()));
  await expect.poll(() => app.counts()).toEqual({ removeSponsored: words.length });
  await shown(words.length + 1);
});

test('3: a node reused while cleaning is off stays visible', async () => {
  app = await launch(feed(post({ meta: 'Sponsored' }) + post()));
  await hidden(1, 'removeSponsored');
  await app.page.evaluate(() => {
    const list = document.getElementById('feed')!;
    (window as unknown as { kept: Element }).kept = list.firstElementChild!;
    list.firstElementChild!.remove();
  });
  await app.settings({ cleanMode: false });
  await expect(app.page.locator('html')).not.toHaveAttribute('data-clarity-enabled');
  await app.page.evaluate(() => document.getElementById('feed')!.prepend((window as unknown as { kept: Element }).kept));
  await expect(child(1)).toBeVisible();
});

test('9: an open popup does not overwrite newer settings', async () => {
  app = await launch();
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${new URL(app.worker!.url()).host}/popup.html`);
  const reels = popup.getByRole('switch', { name: 'Reels in feeds and menus' });
  await expect(reels).toBeVisible();
  await app.settings({ mutedWords: ['newer'], removeStories: false });
  await expect(popup.getByText('newer')).toBeVisible();
  await reels.click();
  await expect
    .poll(() =>
      app.worker!.evaluate(async () => (await (globalThis as any).chrome.storage.sync.get('clarity_settings')).clarity_settings) // eslint-disable-line @typescript-eslint/no-explicit-any
    )
    .toMatchObject({ removeReels: false, removeStories: false, mutedWords: ['newer'] });
});

test('8: the popup offers nothing to save until the settings have been read', async () => {
  app = await launch();
  await app.settings({ mutedWords: ['mine'] });
  await app.context.addInitScript(() => {
    const sync = (globalThis as any).chrome?.storage?.sync; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!sync) return;
    const read = sync.get.bind(sync);
    let failures = 3;
    sync.get = (...args: unknown[]) => {
      if (failures-- > 0) throw new Error('storage is unavailable');
      return read(...args);
    };
  });
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${new URL(app.worker!.url()).host}/popup.html`);
  await expect(popup.getByRole('switch')).toHaveCount(0);
  await expect(popup.getByText('mine')).toBeVisible();
});
