import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/constants';
import { LANGUAGES, VERIFIED_AD_LANGUAGES } from '@/constants/labels';
import { Engine } from '@/content/engine';
import { directUrl } from '@/content/links';
import { languageOf } from '@/content/text';
import type { ExtensionSettings } from '@/types';
import { chain, feed, friendSection, friendsPage, groupsFeed, livePost, sprite } from '../fixtures';

let engine: Engine;

const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

async function run(html: string, path = '/', lang = 'xx', settings: Partial<ExtensionSettings> = {}) {
  window.history.replaceState({}, '', path);
  document.documentElement.setAttribute('lang', lang);
  document.body.innerHTML = html;
  engine = new Engine(document);
  engine.start({ ...DEFAULT_SETTINGS, ...settings });
  await settle();
}

const marks = () => Array.from(document.getElementById('feed')!.children, (el) => el.hasAttribute('data-clarity'));
const marked = (id: string) => document.getElementById(id)!.hasAttribute('data-clarity');

afterEach(() => {
  engine?.stop();
  document.documentElement.removeAttribute('lang');
  document.querySelectorAll('[data-clarity]').forEach((el) => el.removeAttribute('data-clarity'));
  document.body.innerHTML = '';
});

describe('an invented language', () => {
  const labels = sprite(chain('t', '2 zz') + chain('ad', 'Zzad'));
  const badge = (html: string) => html.replace('</span></a>', '</span></a> <div role="button"><svg><title>Zz verified</title></svg></div>');
  const others = (html: string) => html.replace('</h4>', ' zz <div role="button">3 zz</div></h4>');

  it('finds the feed and hides Join and Follow by shape', async () => {
    const posts =
      livePost({ label: 't', follow: 'Zzfollow' }) +
      livePost({ label: 't', join: 'Zzjoin', group: true }) +
      livePost({ label: 't', group: true }) +
      badge(livePost({ label: 't' })) +
      badge(livePost({ label: 't', group: true })) +
      others(livePost({ label: 't' })) +
      livePost({ label: 'ad' });
    await run(feed(posts, 'Zz heading') + labels);
    expect(marks()).toEqual([true, true, false, false, false, false, false]);
    expect(engine.stats()).toMatchObject({ feedFound: true, languageSupported: false });
  });

  it('hides Join on the groups feed, never a joined group', async () => {
    const posts = livePost({ label: 't', join: 'Zzjoin', group: true }) + livePost({ label: 't', group: true });
    await run(groupsFeed(posts) + labels, '/groups/feed/');
    expect(marks()).toEqual([false, true, false, false]);
  });

  it('tells the friends sections apart by their links', async () => {
    const page = friendsPage(
      friendSection('requests', 'Zz', '/friends/requests/', 'z') + friendSection('suggestions', 'Yy', '/friends/suggestions/', 'y')
    );
    await run(page, '/friends');
    expect([marked('requests'), marked('suggestions')]).toEqual([false, true]);
  });

  it.each(['xx', 'en'])('keeps a followed page or joined group whose badge has words (%s)', async (lang) => {
    const wordy = (html: string) =>
      html.replace('</span></a>', '</span></a> <div role="button"><span>Accounts with a verified badge have been authenticated.</span></div>');
    await run(feed(wordy(livePost({ label: 't' })) + wordy(livePost({ label: 't', group: true }))) + labels, '/', lang);
    expect(marks()).toEqual([false, false]);
  });

  it('keeps the words where the language is known', async () => {
    const group = livePost({ label: 't', follow: 'Follow', group: true });
    await run(feed(livePost({ label: 't', follow: 'Zzfollow' }) + group) + labels, '/', 'en-GB');
    expect(marks()).toEqual([false, false]);
    expect(engine.stats().languageSupported).toBe(true);
  });
});

describe('ad words', () => {
  const posts = feed(livePost({ label: 'a' }) + livePost({ label: 'b' })) + sprite(chain('a', 'Ad') + chain('b', 'Reklama'));

  it.each([
    ['en', [true, false]],
    ['pl', [false, true]],
    ['sk-SK', [false, true]],
    ['', [true, true]],
    ['xx', [true, true]],
  ])('on a page in "%s" takes only that language\'s short word', async (lang, expected) => {
    await run(posts, '/', lang);
    expect(marks()).toEqual(expected);
  });

  it('knows the page language under its other names', () => {
    expect(['pt-BR', 'es-419', 'zh-Hant-HK', 'zh-CN', 'no', 'fil', 'iw'].map(languageOf)).toEqual([
      'pt', 'es', 'zh_TW', 'zh_CN', 'nb', 'tl', 'he',
    ]);
    expect(VERIFIED_AD_LANGUAGES).toEqual(['en']);
    for (const words of Object.values(LANGUAGES)) expect(words.ad.length).toBeGreaterThan(0);
  });
});

describe('outgoing links', () => {
  const wrap = (target: string) => `https://l.facebook.com/l.php?u=${encodeURIComponent(target)}&h=abc`;

  it.each([
    [wrap('https://example.com/a?x=1&fbclid=zz'), 'https://example.com/a?x=1'],
    ['https://example.com/?fbclid=zz#top', 'https://example.com/#top'],
    [wrap('javascript:alert(1)'), null],
    [wrap('data:text/html,hi'), null],
    ['https://l.facebook.com/l.php?h=abc', null],
    ['https://www.facebook.com/alex.doe?fbclid=zz', null],
    ['https://example.com/a?x=1', null],
    ['https://l.facebook.com.evil.test/l.php?u=https%3A%2F%2Fexample.com', null],
  ])('%s', (href, expected) => {
    expect(directUrl(href)).toBe(expected);
  });
});
