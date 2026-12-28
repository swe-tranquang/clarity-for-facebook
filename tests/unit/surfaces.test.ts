import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/constants';
import { Engine } from '@/content/engine';
import type { ExtensionSettings } from '@/types';
import {
  chain,
  feed,
  friendSection,
  friendsPage,
  groupsFeed,
  livePost,
  post,
  publicGroupPost,
  reel,
  reelsViewer,
  sprite,
} from '../fixtures';

let engine: Engine;

const settle = () => new Promise((resolve) => setTimeout(resolve, 80));
const sprites = () => sprite(chain('a', 'Ad') + chain('b', '2 h'));

async function run(html: string, settings: Partial<ExtensionSettings> = {}, path = '/') {
  window.history.replaceState({}, '', path);
  document.body.innerHTML = html;
  engine = new Engine(document, (key) => key);
  engine.start({ ...DEFAULT_SETTINGS, ...settings });
  await settle();
}

const byId = (id: string) => document.getElementById(id)!;
const marked = (el: Element) => el.hasAttribute('data-clarity');
const marks = () => Array.from(byId('feed').children, marked);

afterEach(() => {
  engine.stop();
  vi.restoreAllMocks();
  document.querySelectorAll('[data-clarity]').forEach((el) => el.removeAttribute('data-clarity'));
  document.querySelector('[data-clarity-notice]')?.remove();
  document.body.innerHTML = '';
});

describe('groups feed', () => {
  const posts = () =>
    groupsFeed(
      livePost({ label: 'b', join: 'Join', group: true }) +
        livePost({ label: 'b', group: true }) +
        publicGroupPost() +
        livePost({ label: 'b', group: true, message: 'Join', extra: '<div role="button">Join</div>' }) +
        livePost({ label: 'a', group: true })
    ) + sprites();

  it('hides groups not joined and ads, never a joined group', async () => {
    await run(posts(), {}, '/groups/feed/');
    expect(marks()).toEqual([false, true, false, true, false, true, false]);
    expect(engine.stats().counts).toEqual({ removeUnjoinedGroups: 2, removeSponsored: 1 });
  });

  it('keeps them when the switch is off', async () => {
    await run(posts(), { removeUnjoinedGroups: false }, '/groups/feed/');
    expect(engine.stats().counts).toEqual({ removeSponsored: 1 });
  });

  it('does nothing of the kind on a single group page', async () => {
    await run(posts(), {}, '/groups/123/');
    expect(engine.stats().counts).toEqual({ removeSponsored: 1 });
  });
});

describe('friends page', () => {
  const both = () =>
    friendsPage(
      friendSection('requests', 'Friend requests', '/friends/requests/', 'Confirm') +
        friendSection('suggestions', 'People you may know', '/friends/suggestions/', 'Add friend')
    );

  it('hides suggestions, and requests only when asked', async () => {
    await run(both(), {}, '/friends');
    expect([marked(byId('requests')), marked(byId('suggestions')), marked(byId('birthdays'))]).toEqual([false, true, false]);
    engine.apply({ ...DEFAULT_SETTINGS, removeFriendRequests: true, removePeopleYouMayKnow: false });
    await settle();
    expect([marked(byId('requests')), marked(byId('suggestions'))]).toEqual([true, false]);
    expect(document.documentElement.getAttribute('data-clarity-hide')).toBe('reels requests');
  });

  it('knows the sections by their links in an unlisted language', async () => {
    const html = friendsPage(
      friendSection('requests', 'Zzz', '/friends/requests/', 'x') + friendSection('suggestions', 'Yyy', '/friends/suggestions/', 'y')
    );
    await run(html, { removeFriendRequests: true }, '/friends/');
    expect(engine.stats().counts).toEqual({ removeFriendRequests: 1, removePeopleYouMayKnow: 1 });
  });

  it.each(['/friends/requests/', '/friends/suggestions/'])('leaves %s opened directly', async (path) => {
    const html = friendsPage(friendSection('only', 'Friend requests', '/friends/requests/', 'Confirm'));
    await run(html, { removeFriendRequests: true }, path);
    expect(document.querySelector('[data-clarity]')).toBeNull();
  });

  it('shows the sections again after moving to another page', async () => {
    await run(both(), {}, '/friends');
    window.history.replaceState({}, '', '/friends/list/');
    document.querySelectorAll('h2').forEach((heading) => (heading.textContent = 'All friends'));
    await settle();
    expect(document.querySelector('[data-clarity]')).toBeNull();
  });
});

describe('reels viewer', () => {
  const HEIGHT = 700;

  // jsdom has no layout: each card is one screen tall, the first on screen.
  function layout(current = 0) {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const index = this.parentElement?.id === 'feed' ? Array.from(this.parentElement.children).indexOf(this) : 0;
      const top = this.parentElement?.id === 'feed' ? (index - current) * HEIGHT : 0;
      return { top, bottom: top + HEIGHT, height: HEIGHT } as DOMRect;
    });
  }

  it('takes out ads ahead and keeps a friend\'s reel and an "Ad" in a caption', async () => {
    layout();
    await run(reelsViewer(reel() + reel({ side: 'Ad' }) + reel({ caption: 'Ad' }) + reel({ author: 'Ad' })), {}, '/reel/1');
    expect(marks()).toEqual([false, true, false, false]);
    expect(engine.stats().counts).toEqual({ removeSponsored: 1 });
  });

  const captions = [0, 50, 205, 2000].map((length) => 'x '.repeat(length).slice(0, length));

  it.each([false, true])('finds an ad whatever the length of its caption (badge: %s)', async (badge) => {
    layout();
    const cards = captions.map((caption) => reel({ side: 'Ad', caption, badge }));
    await run(reelsViewer(reel() + cards.join('')), {}, '/reel/1');
    expect(marks()).toEqual([false, true, true, true, true]);
  });

  it('never takes "Ad" from a long caption, a comment, a hashtag or above the author', async () => {
    layout();
    const extra = (html: string) => reel().replace('<div class="author">', `<div class="author">${html}`);
    const ordinary = [
      reel({ caption: 'Ad', badge: true }),
      reel({ caption: `${captions[3]}<span>Ad</span><div role="button">See less</div>` }),
      reel({ caption: '<a href="/hashtag/ad"><span>Ad</span></a>' }),
      reel().replace('</div></div></div>', '<ul><li><a href="/bo">Bo</a><div><span>Ad</span></div></li></ul></div></div></div>'),
      extra('<div><span>Ad</span></div>'),
    ];
    await run(reelsViewer(reel() + ordinary.join('')), {}, '/reel/1');
    expect(marks()).toEqual([false, false, false, false, false, false]);
  });

  it('remembers an ad after its label unmounts, until the card shows another author', async () => {
    layout();
    await run(reelsViewer(reel() + reel({ side: 'Ad' }) + reel()), {}, '/reel/1');
    const card = byId('feed').children[1];
    const author = card.querySelector('.author')!;
    author.remove();
    await settle();
    expect(marked(card)).toBe(true);
    card.firstElementChild!.insertAdjacentHTML('beforeend', '<div><a href="/profile.php?id=2">Sam Roe</a><span>Follow</span></div>');
    await settle();
    expect(marked(card)).toBe(false);
  });

  it('does not collapse the reel on screen', async () => {
    layout();
    await run(reelsViewer(reel({ side: 'Ad' }) + reel()), {}, '/reel/1');
    expect(marks()).toEqual([false, false]);
  });

  it('covers the viewer when Reels are blocked, until asked to watch one', async () => {
    layout();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    await run(reelsViewer(reel()), { blockReelsPage: true }, '/reel/1');
    const notice = () => document.querySelector('[data-clarity-notice]');
    const video = document.querySelector('video')!;
    expect(video.muted).toBe(true);
    expect(notice()!.shadowRoot!.textContent).toContain('reelsBlocked');
    notice()!.shadowRoot!.querySelector('button')!.click();
    await settle();
    expect(notice()).toBeNull();
    expect(video.muted).toBe(false);
    expect(play).toHaveBeenCalled();
    window.history.replaceState({}, '', '/reel/2');
    byId('feed').insertAdjacentHTML('beforeend', reel());
    await settle();
    expect(notice()).not.toBeNull();
    engine.apply({ ...DEFAULT_SETTINGS, blockReelsPage: false });
    expect(notice()).toBeNull();
  });
});

describe('codex second review', () => {
  it('1: does not read the author or modules inside something shared, before the outer post is drawn', async () => {
    const shared = '<div role="article"><div data-ad-rendering-role="profile_name"><h4><a href="/page">Shop</a></h4></div>' +
      '<svg><use xlink:href="#a"></use></svg></div>';
    const reelsShare = '<div role="article"><h3>Reels</h3><a href="/reel/1">1</a><a href="/reel/2">2</a></div>';
    await run(feed(post() + `<div><div><div aria-posinset="90" role="article">${shared}</div></div></div>` +
      `<div><div><div aria-posinset="91" role="article">${reelsShare}</div></div></div>`) + sprites());
    expect(marks()).toEqual([false, false, false]);
  });

  it('2: reads the author past a header control that carries a button role', async () => {
    const ad = livePost({ label: 'a' }).replace(
      '<div class="header">',
      '<div class="header"><div data-ad-rendering-role="hide_button" role="button"></div><div data-ad-preview="header"></div>'
    );
    await run(feed(ad + livePost({ label: 'b' })) + sprites());
    expect(marks()).toEqual([true, false]);
  });

  it('3: finds a feed that started empty', async () => {
    await run(feed('') + sprites());
    for (let i = 0; i < 2; i++) byId('feed').insertAdjacentHTML('beforeend', '<div><div></div></div>');
    await settle();
    const bare = (label: string) =>
      livePost({ label })
        .replace(/ data-ad-rendering-role="(profile_name|like_button)"/g, '')
        .replace(/ data-ad-rendering-role="story_message"/, '');
    byId('feed').children[0].innerHTML = bare('a');
    byId('feed').children[1].innerHTML = bare('b');
    await settle();
    expect(marks()).toEqual([true, false]);
  });

  it('4: unhides a hidden unit that ends up inside another', async () => {
    const ad = post({ meta: 'Sponsored' });
    await run(`<div role="main"><div id="holder">${ad}</div><div id="outer"></div></div>`, {}, '/someone');
    const unit = document.querySelector('#holder [aria-posinset]')!;
    expect(marked(unit)).toBe(true);
    byId('outer').setAttribute('aria-posinset', '5');
    byId('outer').append(unit);
    await settle();
    engine.apply({ ...DEFAULT_SETTINGS, removeSponsored: false });
    await settle();
    expect(marked(unit)).toBe(false);
  });
});
