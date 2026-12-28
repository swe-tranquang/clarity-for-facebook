import { expect, test } from '@playwright/test';
import { chain, feed, livePost, sprite, stories } from '../fixtures';
import { launch, type Harness } from './extension';

let app: Harness;

test.afterEach(async () => {
  await app?.close();
});

const child = (index: number) => app.page.locator(`#feed > div:nth-child(${index})`);
const marks = () =>
  app.page.evaluate(() => Array.from(document.getElementById('feed')!.children, (el) => el.hasAttribute('data-clarity')));

const languages = [
  { name: 'English', heading: 'Feed posts', tray: 'Stories', ad: 'Ad', time: '2 h', follow: 'Follow', join: 'Join' },
  { name: 'Vietnamese', heading: 'Bài viết trên Bảng feed', tray: 'Tin', ad: 'Quảng cáo', time: '2 giờ', follow: 'Theo dõi', join: 'Tham gia' },
];

for (const l of languages) {
  test(`live structure in ${l.name}`, async () => {
    const shared = `<div><div data-ad-rendering-role="profile_name"><h4><a href="/shop">Shop</a></h4></div><a href="/?y"><svg><use xlink:href="#ad"></use></svg></a></div>`;
    // The fold keeps the late label off screen, where it is collapsed at once.
    app = await launch(
      stories(l.tray) +
        '<div style="height: 2000px"></div>' +
        feed(
          livePost({ label: 'ad', cta: true }) +
            livePost({ label: 'time', author: l.ad, message: l.ad }) +
            livePost({ label: 'time', follow: l.follow }) +
            livePost({ label: 'time', join: l.join, group: true }) +
            livePost({ label: 'time', extra: shared }) +
            livePost({ label: 'late' }),
          l.heading
        ) +
        sprite(chain('ad', l.ad) + chain('time', l.time))
    );
    await expect(child(4)).toHaveAttribute('data-clarity', '');
    await expect(app.page.locator('#stories')).toBeHidden();
    expect(await marks()).toEqual([true, false, true, true, false, false]);
    await expect.poll(() => app.counts()).toEqual({ removeSponsored: 1, removeSuggested: 1, removeUnjoinedGroups: 1, removeStories: 1 });
    await expect(child(1)).toBeHidden();

    await app.page.evaluate((html) => document.getElementById('sprite')!.insertAdjacentHTML('beforeend', html), chain('late', l.ad));
    await expect(child(6)).toHaveAttribute('data-clarity', '');
    await expect.poll(() => app.counts()).toMatchObject({ removeSponsored: 2 });

    // Facebook reuses the node for another post.
    await app.page.evaluate((markup) => {
      const holder = document.createElement('div');
      holder.innerHTML = markup;
      document.querySelector('#feed > div')!.innerHTML = holder.firstElementChild!.innerHTML;
    }, livePost({ label: 'time', author: 'A friend' }));
    await expect(child(1)).toBeVisible();
    await expect(child(1)).not.toHaveAttribute('data-clarity');
  });
}

test('lives alongside another extension', async () => {
  app = await launch(
    feed(livePost({ label: 'ad' }) + livePost({ label: 'time', follow: 'Follow' }) + livePost({ label: 'time' })) +
      sprite(chain('ad', 'Ad') + chain('time', '2 h'))
  );
  await expect(child(2)).toHaveAttribute('data-clarity', '');

  await app.page.evaluate(() => {
    document.documentElement.setAttribute('sf-fb-hide-reels', 'true');
    const feed = document.getElementById('feed')!;
    (feed.children[2] as HTMLElement).style.display = 'none';
    feed.children[0].insertAdjacentHTML('afterend', '<div id="foreign" style="height: 10px">Other extension</div>');
  });
  const foreign = app.page.locator('#foreign');
  const theirs = child(4);
  await expect(foreign).toBeVisible();
  await expect(foreign).not.toHaveAttribute('data-clarity');
  await expect(theirs).not.toHaveAttribute('data-clarity');
  expect(await app.counts()).toEqual({ removeSponsored: 1, removeSuggested: 1 });

  await app.settings({ cleanMode: false });
  await expect(app.page.locator('[data-clarity]')).toHaveCount(0);
  await expect(theirs).toHaveAttribute('style', 'display: none;');
  await expect(app.page.locator('html')).toHaveAttribute('sf-fb-hide-reels', 'true');
});
