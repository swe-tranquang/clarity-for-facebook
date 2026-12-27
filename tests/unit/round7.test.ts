import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/constants';
import { isReelAd } from '@/content/detect';
import { Engine } from '@/content/engine';
import { directUrl, LinkCleaner } from '@/content/links';
import { ReelsPage } from '@/content/reels';
import type { ExtensionSettings } from '@/types';
import { chain, livePost, reel, reelsViewer, sprite } from '../fixtures';

let engine: Engine | undefined;
const wait = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));
const byId = (id: string) => document.getElementById(id)!;
const go = (path: string) => window.history.pushState({}, '', path);
const marked = (id: string) => byId(id).hasAttribute('data-clarity');
const named = (id: string, html: string) => html.replace('class="child"', `class="child" id="${id}"`);
const post = (id: string, options: Partial<Parameters<typeof livePost>[0]> = {}) => named(id, livePost({ label: 't', ...options }));
const suggested = post('suggested', { follow: 'Follow' });
const home = (units: string) => `<div role="main"><div><h3>Feed posts</h3><div id="list">${units}</div></div></div>`;

async function run(html: string, path = '/', settings: Partial<ExtensionSettings> = {}) {
  window.history.replaceState({}, '', path);
  document.documentElement.setAttribute('lang', 'en');
  document.body.innerHTML = html + sprite(chain('t', '2 h'));
  engine = new Engine(document);
  engine.start({ ...DEFAULT_SETTINGS, ...settings });
  await wait();
}

afterEach(() => {
  engine?.stop();
  engine = undefined;
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('lang');
  document.body.innerHTML = '';
});

describe('a kept page that was never seen while filtering', () => {
  for (const [how, hide, show] of [
    ['aria-hidden', (el: HTMLElement) => el.setAttribute('aria-hidden', 'true'), (el: HTMLElement) => el.removeAttribute('aria-hidden')],
    ['display:none', (el: HTMLElement) => (el.style.display = 'none'), (el: HTMLElement) => (el.style.display = '')],
  ] as const) {
    it(`is scanned when its wrapper loses ${how}, after the address has changed`, async () => {
      await run(`<div id="kept">${home(post('plain') + suggested)}</div><div id="other"></div>`, '/', { cleanMode: false });
      go('/groups/123/');
      hide(byId('kept'));
      byId('other').innerHTML = '<div role="main"><h1>Club</h1></div>';
      await wait();
      engine!.apply({ ...DEFAULT_SETTINGS });
      await wait();
      go('/');
      byId('other').innerHTML = '';
      await wait();
      show(byId('kept'));
      await wait();
      expect([marked('plain'), marked('suggested')]).toEqual([false, true]);
    });
  }
});

describe('a feed that is reused in part', () => {
  it('takes the new page when most of its posts are replaced', async () => {
    const many = Array.from({ length: 5 }, (_, i) => post(`p${i}`, { author: `Person ${i}` })).join('');
    await run(home(many), '/', { removeUnjoinedGroups: true });
    go('/groups/123/');
    const list = byId('list');
    while (list.children.length > 1) list.lastElementChild!.remove();
    list.insertAdjacentHTML('beforeend', post('a', { author: 'Kim', join: 'Join', group: true }) + post('b', { author: 'Lee', follow: 'Follow' }));
    await wait();
    expect([marked('a'), marked('b')]).toEqual([false, false]);
  });

  it('judges the page again when a new label is taken back', async () => {
    await run(`<div id="kept">${home(post('plain') + suggested)}</div>`);
    expect(marked('suggested')).toBe(true);
    go('/groups/123/');
    for (const name of document.querySelectorAll('[data-ad-rendering-role="profile_name"]')) name.replaceWith(name.cloneNode(true));
    await wait();
    expect(marked('suggested')).toBe(false);
    byId('kept').setAttribute('aria-hidden', 'true');
    await wait(1800);
    expect(marked('suggested')).toBe(true);
  });
});

it('a marketplace card reused as a post is judged as a post', async () => {
  const card = '<div id="card"><a href="/marketplace/item/1/"><img alt=""></a><span>Chair</span></div>';
  await run(`<div role="main" id="market"><div id="grid">${card}<div><a href="/marketplace/item/2/"><img alt=""></a></div></div></div>`, '/marketplace/');
  const reused = byId('card');
  go('/');
  document.body.innerHTML = home(post('plain')) + sprite(chain('t', '2 h'));
  byId('list').append(reused);
  reused.innerHTML = `${livePost({ label: 't', extra: '<a href="https://shop.example/"><img alt=""></a><span>Sponsored</span>' })}`;
  await wait();
  expect(marked('card')).toBe(false);
});

it('blocking reels leaves the video of the page being left alone', async () => {
  window.history.replaceState({}, '', '/reel/123');
  document.body.innerHTML = '<div role="main"><video></video></div>';
  const video = document.querySelector('video')!;
  const pause = vi.spyOn(video, 'pause').mockImplementation(() => undefined);
  const play = vi.spyOn(video, 'play').mockResolvedValue(undefined);
  Object.defineProperty(video, 'paused', { value: false });
  const page = new ReelsPage(document, () => '');
  page.update(true);
  expect([video.muted, pause.mock.calls.length]).toEqual([false, 0]);
  document.querySelector('[data-clarity-notice]')!.shadowRoot!.querySelector('button')!.click();
  expect(play).not.toHaveBeenCalled();
  page.update(false);
});

describe('a reel label', () => {
  const card = (html: string) => {
    document.body.innerHTML = reelsViewer(html);
    return byId('feed').firstElementChild!;
  };

  it('is not the first words of a caption split over elements', () => {
    const split = '<div><div><video></video><div><a href="/creator">Creator</a><div><span>Ad</span><span> campaign behind the scenes</span></div></div></div></div>';
    expect(isReelAd(card(split), 'en')).toBe(false);
  });

  it('is read beside captions of 205 and 209 characters', () => {
    for (const length of [205, 209]) expect(isReelAd(card(reel({ side: 'Ad', caption: 'x'.repeat(length) })), 'en')).toBe(true);
  });
});

describe('links', () => {
  const wrapped = (to: string) => `https://l.facebook.com/l.php?u=${encodeURIComponent(to)}&h=x`;
  const use = (link: Element) =>
    ['pointerdown', 'mousedown', 'click'].forEach((type) => link.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })));

  function cleaner(href: string) {
    document.body.innerHTML = `<div role="main"><a>out</a></div>`;
    const link = document.querySelector('a')!;
    link.setAttribute('href', href);
    link.addEventListener('click', (event) => event.preventDefault());
    const links = new LinkCleaner(document);
    links.listen(true);
    links.use(true);
    return { link, links };
  }

  it('drops fbclid however its name is written', () => {
    expect(directUrl(wrapped('https://shop.example/?%66bclid=x&a=%20'))).toBe('https://shop.example/?a=%20');
  });

  it('keeps the first original when a link is used again', () => {
    const href = wrapped('https://shop.example/?%66bclid=x');
    const { link, links } = cleaner(href);
    use(link);
    links.use(false);
    links.listen(false);
    expect(link.getAttribute('href')).toBe(href);
  });

  it('holds on to no link that left the page', () => {
    const { link, links } = cleaner(wrapped('https://shop.example/'));
    use(link);
    link.remove();
    links.use(false);
    links.listen(false);
    expect(link.getAttribute('href')).toBe('https://shop.example/');
  });
});

it('a page drawn under a viewer is filtered as soon as closing it shows the address', async () => {
  await run('<div id="kept"></div><div role="dialog" id="viewer">Photo</div>', '/photo/');
  const card = (id: number, label: string) => `<div id="card${id}"><a href="/marketplace/item/${id}/"><img alt=""></a><span>${label}</span></div>`;
  byId('kept').innerHTML = `<div role="main"><div>${card(1, 'Sponsored')}${card(2, 'Chair')}</div></div>`;
  await wait();
  go('/marketplace/');
  byId('viewer').remove();
  // Before the address is next polled for.
  await wait(0);
  expect(marked('card1')).toBe(true);
});

it('a feed that fills under a viewer takes the label of the page holding it', async () => {
  await run('<div role="main" id="page"></div>', '/groups/feed/', { removeUnjoinedGroups: true });
  go('/photo/');
  byId('page').innerHTML = `<div role="feed">${post('joined')}${post('stranger', { join: 'Join', group: true })}</div>`;
  await wait();
  expect([marked('joined'), marked('stranger')]).toEqual([false, true]);
});
