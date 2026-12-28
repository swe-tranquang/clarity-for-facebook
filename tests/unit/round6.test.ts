import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/constants';
import { Engine } from '@/content/engine';
import { directUrl, LinkCleaner } from '@/content/links';
import type { ExtensionSettings } from '@/types';
import { chain, feed, livePost, reel, reelsViewer, sprite } from '../fixtures';

let engine: Engine;
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

async function run(html: string, path = '/', lang = 'en', settings: Partial<ExtensionSettings> = {}) {
  window.history.replaceState({}, '', path);
  document.documentElement.setAttribute('lang', lang);
  document.body.innerHTML = html;
  engine = new Engine(document);
  engine.start({ ...DEFAULT_SETTINGS, ...settings });
  await settle();
}

const byId = (id: string) => document.getElementById(id)!;
const marks = () => Array.from(byId('feed').children, (el) => el.getAttribute('data-clarity'));
const labels = sprite(chain('t', '2 h') + chain('ad', 'Ad'));

afterEach(() => {
  engine?.stop();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('lang');
  document.body.innerHTML = '';
});

describe('ordinary posts stay', () => {
  it('a followed page whose badge, silent on screen, comes after a dot', async () => {
    const badge = '<span> · </span><div role="button"><span style="position:absolute">Verified</span></div>';
    await run(feed(livePost({ label: 't' }).replace('</span></a>', `</span></a>${badge}`)) + labels, '/', 'xx');
    expect(marks()).toEqual([null]);
  });

  it('a share of a group the reader has not joined', async () => {
    const share =
      '<div><div data-ad-rendering-role="profile_name"><h4><a href="/groups/9/">Club</a> <span>·</span> <div role="button">Join</div></h4></div></div>';
    await run(feed(livePost({ label: 't', extra: share })) + labels, '/', 'en', { removeUnjoinedGroups: true });
    expect(marks()).toEqual([null]);
  });

  it('a post by a group that carries Join and shares something', async () => {
    const share = '<div><div data-ad-rendering-role="profile_name"><h4><a href="/bo">Bo</a></h4></div></div>';
    await run(feed(livePost({ label: 't', join: 'Join', group: true, extra: share })) + labels, '/', 'en', {
      removeUnjoinedGroups: true,
    });
    expect(marks()).toEqual([null]);
  });

  it('a page called Reels that links two of them under that heading', async () => {
    const extra = '<h3>Reels</h3><a href="/reel/1">1</a><a href="/reel/2">2</a>';
    await run(feed(livePost({ label: 't', author: 'Reels', extra })) + labels);
    expect(marks()).toEqual([null]);
  });

  it('two posts in one child, one of them an ad', async () => {
    const two = livePost({ label: 'ad' }).replace(/<\/div>$/, '') + livePost({ label: 't' }) + '</div>';
    await run(feed(two) + labels);
    expect(marks()).toEqual([null]);
  });

  it("a group member called like the ad label", async () => {
    const post = livePost({ label: 't', group: true }).replace('<span>Sam Roe</span>', '<span>Ad</span>');
    await run(feed(post) + labels);
    expect(marks()).toEqual([null]);
  });

  it('contacts and birthdays beside an ad in the right column', async () => {
    await run(
      `<div role="complementary"><div><div id="ads"><h3>Sponsored</h3><a href="https://shop.example/">Shop</a></div>
        <div id="contacts"><h3>Contacts</h3><a href="/messages/t/1">Bo</a></div></div></div>`
    );
    expect(byId('ads').hasAttribute('data-clarity')).toBe(true);
    expect(byId('contacts').closest('[data-clarity]')).toBeNull();
  });
});

describe('the same post', () => {
  const onScreen = () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100, height: 100 } as DOMRect);
  };
  const label = (id: string) => byId('feed').querySelector('use')!.setAttribute('xlink:href', `#${id}`);
  const relabel = async (id: string) => {
    label(id);
    byId('feed').children[0].querySelector('[role="button"]')!.setAttribute('aria-label', id);
    await settle();
  };

  it('stays hidden once hidden, however its label flickers', async () => {
    onScreen();
    await run(feed(livePost({ label: 'ad' })) + labels);
    await relabel('t');
    expect(marks()).toEqual([null]);
    await relabel('ad');
    expect(marks()).toEqual(['']);
    vi.unstubAllGlobals();
  });

  it('is counted once; another author in the same element is another post', async () => {
    await run(feed(livePost({ label: 'ad' })) + labels);
    const child = byId('feed').children[0];
    const draw = async (author: string, label: string) => {
      const holder = document.createElement('div');
      holder.innerHTML = livePost({ label, author });
      child.replaceChildren(...holder.firstElementChild!.childNodes);
      await settle();
    };
    await draw('Alex Doe', 'ad');
    await draw('A Friend', 't');
    await draw('Another Shop', 'ad');
    expect(engine.takeHidden()).toBe(2);
  });
});

describe('languages with words for ads only', () => {
  it('fall back to shape for Follow and Join, and say what they cannot do', async () => {
    const posts =
      livePost({ label: 't', follow: 'עקוב' }) + livePost({ label: 't', join: 'הצטרף', group: true }) + livePost({ label: 't' });
    await run(feed(posts) + labels, '/', 'he', { removeUnjoinedGroups: true });
    expect(marks()).toEqual(['', '', null]);
    expect(engine.stats().languageSupported).toBe(false);
  });
});

describe('search tabs', () => {
  it('/search/posts/ is a page of its own, and stays one under a photo', async () => {
    await run(`<div role="main"><div id="results"><div role="article" id="hit"><a href="/x">x</a></div></div></div>`, '/search/posts/');
    window.history.pushState({}, '', '/photo/?fbid=1');
    byId('hit').innerHTML = livePost({ label: 'ad' });
    document.body.insertAdjacentHTML('beforeend', labels);
    await settle();
    expect(byId('hit').hasAttribute('data-clarity')).toBe(true);
  });
});

describe('reels', () => {
  const layout = () => {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const index = this.parentElement?.id === 'feed' ? Array.from(this.parentElement.children).indexOf(this) : 0;
      return { top: index * 800, bottom: (index + 1) * 800, height: 800 } as DOMRect;
    });
  };

  it('keeps an ad hidden while the author link outlives the label', async () => {
    layout();
    await run(reelsViewer(reel() + reel({ side: 'Ad' }) + reel()), '/reel/1');
    const card = byId('feed').children[1];
    card.querySelectorAll('.author span').forEach((span) => span.remove());
    await settle();
    expect(card.hasAttribute('data-clarity')).toBe(true);
  });

  it('leaves an ad with nothing after it blank, in its place', async () => {
    layout();
    await run(reelsViewer(reel() + reel({ side: 'Ad' })), '/reel/1');
    expect(marks()).toEqual([null, 'blank']);
  });

  it('blocks again after the one reel asked for is left and returned to', async () => {
    layout();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    await run(reelsViewer(reel()), '/reel/1', 'en', { blockReelsPage: true });
    const notice = () => document.querySelector('[data-clarity-notice]');
    notice()!.shadowRoot!.querySelector('button')!.click();
    for (const path of ['/', '/reel/1']) {
      window.history.pushState({}, '', path);
      document.body.append(document.createElement('i'));
      await settle();
    }
    expect(notice()).not.toBeNull();
  });
});

describe('clean links', () => {
  it('keep every byte of the address but the tracking', () => {
    const wrap = (to: string) => `https://l.facebook.com/l.php?u=${encodeURIComponent(to)}&h=x`;
    const signed = 'https://example.com/get?file=a%20b&token=~abc&k=1&k=2';
    expect(directUrl(wrap(signed))).toBe(signed);
    expect(directUrl(wrap('https://example.com/get?fbclid=z&file=a%20b&fbclid=y#p'))).toBe('https://example.com/get?file=a%20b#p');
    expect(directUrl(wrap('https://example.com/?fbclid=z'))).toBe('https://example.com/');
  });

  it("are put back as Facebook wrote them when switched off, and are out of its handlers' reach", () => {
    const wrapped = 'https://l.facebook.com/l.php?u=https%3A%2F%2Fexample.com%2F&h=x';
    document.body.innerHTML = `<div role="main"><a href="${wrapped}" rel="nofollow">x</a></div>`;
    const link = document.querySelector('a')!;
    const theirs = vi.fn();
    const cleaner = new LinkCleaner(document);
    cleaner.listen(true);
    for (const type of ['pointerdown', 'mouseup']) window.addEventListener(type, theirs, true);
    cleaner.use(true);
    for (const type of ['pointerdown', 'mouseup']) link.dispatchEvent(new Event(type, { bubbles: true }));
    expect(link.getAttribute('href')).toBe('https://example.com/');
    expect(theirs).not.toHaveBeenCalled();
    cleaner.use(false);
    expect([link.getAttribute('href'), link.getAttribute('rel')]).toEqual([wrapped, 'nofollow']);
    cleaner.listen(false);
  });
});
