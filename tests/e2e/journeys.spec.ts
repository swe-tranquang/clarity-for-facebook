import { expect, test, type Page } from '@playwright/test';
import { chain, friendSection, friendsPage, livePost, sprite } from '../fixtures';
import { launch, type Harness } from './extension';

let serial = 0;
/** `gone` posts must never be on screen again once judged; `keep` posts are never to be hidden. */
const tag = (kind: 'gone' | 'keep', html: string) =>
  html.replace('<div class="child">', `<div class="child" data-${kind}="${++serial}">`);

const badge = `<div role="button"><span style="position:absolute;clip:rect(0 0 0 0);width:1px;height:1px;overflow:hidden">Accounts with a verified badge have been authenticated.</span><svg width="12" height="12"><title>Verified</title></svg></div>`;
const verified = (html: string) => html.replace('</span></a>', `</span></a> ${badge}`);
const tall = '<br>'.repeat(6);

const suggested = () => tag('gone', livePost({ label: 't', follow: 'Follow', message: `suggested${tall}` }));
const verifiedSuggested = () => tag('gone', verified(livePost({ label: 't', follow: 'Follow', message: `page${tall}` })));
const unjoined = () => tag('gone', livePost({ label: 't', join: 'Join', group: true, message: `group${tall}` }));
const ad = () => tag('gone', livePost({ label: 'ad', message: `shop${tall}` }));
const friend = (name = 'A friend') => tag('keep', livePost({ label: 't', author: name, message: `hello${tall}` }));
const followed = () => tag('keep', verified(livePost({ label: 't', author: 'Followed page', message: `news${tall}` })));
const joined = () => tag('keep', livePost({ label: 't', author: 'My club', group: true, message: `meet${tall}` }));
const mixed = () =>
  friend('Ann') + suggested() + followed() + unjoined() + joined() + ad() + verifiedSuggested() + friend('Bo') + suggested() + unjoined() + friend('Cy');

const homeFeed = (posts: string) => `<div role="main"><div><h3>Feed posts</h3><div id="home">${posts}</div></div></div>`;
const groups = () =>
  `<div role="main"><div role="feed" id="groups"><div><span>Recent activity</span></div>${unjoined() + joined() + unjoined() + joined()}</div></div>`;
// On a group's own page, and on a page's timeline, a Join or Follow button says nothing about the post.
const ownGroup = () => `<div role="main"><div id="group">${tag('keep', livePost({ label: 't', join: 'Join', group: true })) + joined()}</div></div>`;
const friends = () =>
  friendsPage(
    friendSection('requests', 'Friend requests', '/friends/requests/', 'Confirm') +
      friendSection('suggestions', 'People you may know', '/friends/suggestions/', 'Add friend').replace('<div id="suggestions">', '<div id="suggestions" data-gone="pymk">')
  );
const search = () => `<div role="main"><div role="article">${friend('Found')}</div></div>`;
const market = () => `<div role="main"><a href="/marketplace/item/1"><img alt="">Bike</a></div>`;

interface Pages {
  [route: string]: string;
}

/** A single-page app like Facebook's: pages stay in the DOM under one another and under dialogs. */
function spa([first, pages]: [string, Pages]) {
  const root = document.getElementById('app')!;
  const holders = new Map<string, HTMLElement>();
  const dialogs = () => document.querySelectorAll('[role="dialog"]').forEach((el) => el.remove());
  const show = (route: string) => {
    let holder = holders.get(route);
    if (!holder) {
      holder = document.createElement('div');
      holder.innerHTML = pages[route];
      holders.set(route, holder);
      root.append(holder);
    }
    holders.forEach((el) => (el.style.display = el === holder ? '' : 'none'));
  };
  // Likes, comments and timestamps keep changing underneath.
  const stir = () =>
    document.querySelectorAll('[data-gone] > div, [data-keep] > div').forEach((post) => {
      const note = document.createElement('span');
      post.append(note);
      requestAnimationFrame(() => note.remove());
    });
  const dialog = (path: string, html: string) => {
    history.pushState({ dialog: true }, '', path);
    dialogs();
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.style.cssText = 'position:fixed;inset:0;background:#000d;color:#fff;z-index:2';
    box.innerHTML = `${html}<button id="close">Close</button><button id="next">Next photo</button>`;
    document.body.append(box);
    box.querySelector('#close')!.addEventListener('click', () => history.back());
    let photo = 1;
    box.querySelector('#next')!.addEventListener('click', () => {
      history.replaceState({ dialog: true }, '', `/photo/?fbid=${++photo}`);
      box.append(document.createElement('img'));
      stir();
    });
    stir();
  };
  window.addEventListener('popstate', () => {
    dialogs();
    show(location.pathname);
    stir();
  });
  document.addEventListener('keydown', (event) => event.key === 'Escape' && history.back());

  const seen = new Set<string>();
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.cssText = 'position:fixed;bottom:0;height:1px;display:block';
  let width = 1;
  let step = 'start';
  new ResizeObserver(() => {
    for (const el of document.querySelectorAll('[data-gone]')) {
      if (el.getBoundingClientRect().height > 0) seen.add(`${step}: ${el.getAttribute('data-gone')}`);
    }
  }).observe(probe);
  const tick = () => {
    probe.style.width = `${(width = 3 - width)}px`;
    requestAnimationFrame(tick);
  };

  Object.assign(window, {
    fb: {
      dialog,
      stir,
      go(route: string) {
        history.pushState({}, '', route);
        dialogs();
        show(route);
        stir();
      },
      /** Clicking Home while on it: the same list gets new posts. */
      refresh(posts: string) {
        document.getElementById('home')!.innerHTML = posts;
      },
      /** A list that scrolls far reuses its nodes for other posts. */
      recycle(from: string, to: string) {
        const node = document.querySelector<HTMLElement>(from)!;
        const holder = document.createElement('div');
        holder.innerHTML = to;
        const next = holder.firstElementChild as HTMLElement;
        node.innerHTML = next.innerHTML;
        for (const name of ['data-gone', 'data-keep']) {
          node.removeAttribute(name);
          if (next.hasAttribute(name)) node.setAttribute(name, next.getAttribute(name)!);
        }
      },
      name: (value: string) => (step = value),
      seen: () => Array.from(seen),
    },
  });
  history.replaceState({}, '', first);
  show(first);
  requestAnimationFrame(tick);
}

type Fb = {
  dialog(path: string, html: string): void;
  stir(): void;
  go(route: string): void;
  refresh(posts: string): void;
  recycle(from: string, to: string): void;
  name(value: string): void;
  seen(): string[];
};
const fb = <T,>(page: Page, run: (fb: Fb, arg: T) => unknown, arg?: T) =>
  page.evaluate(([source, value]) => (0, eval)(`(${source})`)((window as unknown as { fb: unknown }).fb, value), [run.toString(), arg] as const);

let app: Harness;
test.afterEach(async () => {
  await app.close();
});

async function open(): Promise<Page> {
  const pages: Pages = {
    '/': homeFeed(mixed()),
    '/groups/feed/': groups(),
    '/groups/123/': ownGroup(),
    '/friends': friends(),
    '/marketplace/': market(),
    '/search/top/': search(),
  };
  app = await launch(`<div id="app"></div>${sprite(chain('ad', 'Ad') + chain('t', '2 h'))}`);
  const { page } = app;
  await page.waitForTimeout(400);
  await page.evaluate(spa, ['/', pages] as [string, Pages]);
  await page.waitForTimeout(600);
  return page;
}

/** Nothing hidden has been on screen, and nothing that should show is hidden. */
async function check(page: Page, step: string) {
  await page.waitForTimeout(250);
  expect(await fb<undefined>(page, (f) => f.seen()), step).toEqual([]);
  expect(await page.locator('[data-keep][data-clarity], [data-keep] [data-clarity]').count(), `${step}: kept posts`).toBe(0);
  const visible = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-gone]'))
      .filter((el) => !el.hasAttribute('data-clarity'))
      .map((el) => el.getAttribute('data-gone'))
  );
  expect(visible, `${step}: all still marked`).toEqual([]);
}

const photo = (page: Page) => fb<undefined>(page, (f) => f.dialog('/photo/?fbid=1', '<img alt="">'));
const go = (page: Page, route: string) => fb(page, (f, to: string) => f.go(to), route);
const name = (page: Page, step: string) => fb(page, (f, value: string) => f.name(value), step);

test('photos, posts, reels and stories opened over the feed', async () => {
  const page = await open();
  await check(page, 'start');
  for (const [step, close] of [
    ['button', () => page.locator('#close').click()],
    ['Escape', () => page.keyboard.press('Escape')],
    ['browser back', () => page.goBack()],
  ] as const) {
    await name(page, `photo, ${step}`);
    await photo(page);
    await check(page, `photo open (${step})`);
    await close();
    await check(page, `photo closed by ${step}`);
  }
  await photo(page);
  await name(page, 'next photo');
  await page.locator('#next').click();
  await page.locator('#next').click();
  await check(page, 'next photo');
  await page.locator('#close').click();
  for (const [step, path] of [
    ['post by its time link', '/alex.doe/posts/123'],
    ['a reel', '/reel/55'],
    ['a story', '/stories/9/'],
    ['a video', '/watch/'],
  ]) {
    await name(page, step);
    await fb(page, (f, to: string) => f.dialog(to, '<video></video>'), path);
    await check(page, step);
    await page.goBack();
    await check(page, `back from ${step}`);
  }
});

test('moving between pages that stay in the DOM', async () => {
  const page = await open();
  for (const route of ['/groups/feed/', '/', '/friends', '/', '/groups/123/', '/', '/marketplace/', '/', '/search/top/', '/']) {
    await name(page, `to ${route}`);
    await go(page, route);
    await check(page, `to ${route}`);
  }
  for (let i = 0; i < 6; i++) {
    await page.goBack();
    await check(page, `back ${i + 1}`);
  }
});

test('a list reused for another page is judged as that page', async () => {
  const page = await open();
  await name(page, 'reused');
  // The same list, now showing a group's own page, where a Join button says nothing about the post.
  await fb(page, (f, posts: string) => {
    history.pushState({}, '', '/groups/123/');
    f.refresh(posts);
  }, tag('keep', livePost({ label: 't', join: 'Join', group: true, author: 'This group' })) + joined() + friend('Member'));
  await check(page, 'group page in the same list');
});

test('refresh, settings under a photo, scrolling, a hidden tab and resizing', async () => {
  const page = await open();
  await name(page, 'refresh');
  await fb(page, (f, posts: string) => f.refresh(posts), mixed());
  await check(page, 'Home clicked while home');

  await photo(page);
  await name(page, 'setting under a photo');
  await app.settings({ mutedWords: ['unrelated'], removeFriendRequests: true });
  await check(page, 'filter switched with a photo open');
  await page.locator('#close').click();
  await check(page, 'closed after switching');

  await name(page, 'scrolling');
  for (const y of [3000, -3000, 1200, -600, 2000, -2000]) {
    await page.mouse.wheel(0, y);
    await fb<undefined>(page, (f) => f.stir());
    await page.waitForTimeout(30);
  }
  await check(page, 'fast scrolling');

  await name(page, 'hidden tab');
  const other = await app.context.newPage();
  await other.bringToFront();
  await fb<undefined>(page, (f) => f.stir());
  await other.waitForTimeout(300);
  await page.bringToFront();
  await check(page, 'tab shown again');

  await name(page, 'resize');
  await page.setViewportSize({ width: 900, height: 500 });
  await page.setViewportSize({ width: 1400, height: 900 });
  await check(page, 'resized');

  await name(page, 'recycled');
  await fb(page, (f, to: string) => f.recycle('#home > [data-gone]', to), friend('Recycled'));
  await check(page, 'hidden node given to a friend');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await fb(page, (f, to: string) => f.recycle('#home > [data-keep]', to), suggested());
  await page.waitForTimeout(100);
  await page.evaluate(() => window.scrollTo(0, 0));
  await check(page, 'friend node given to a suggestion');
});

test('a photo opened by its address first, then closed', async () => {
  app = await launch(homeFeed(friend() + suggested() + unjoined()) + sprite(chain('t', '2 h')), undefined, '/photo/?fbid=1');
  const { page } = app;
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    document.body.style.minHeight = '3000px';
    history.pushState({}, '', '/');
    document.querySelector('[role="main"]')!.append(document.createElement('div'));
  });
  await page.waitForTimeout(300);
  // Seen unhidden under the photo, so they go once out of view.
  await page.evaluate(() => window.scrollTo(0, 2500));
  await expect(page.locator('[data-gone][data-clarity]')).toHaveCount(2);
  await expect(page.locator('[data-keep][data-clarity]')).toHaveCount(0);
});
