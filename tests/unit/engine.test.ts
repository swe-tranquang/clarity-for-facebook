import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/constants';
import { LANGUAGES } from '@/constants/labels';
import { Engine } from '@/content/engine';
import type { ExtensionSettings } from '@/types';
import {
  chain,
  feed,
  groupCarousel,
  livePost,
  peopleYouMayKnow,
  post,
  reels,
  skeleton,
  sprite,
  stories,
} from '../fixtures';

let engine: Engine;

const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

async function run(html: string, settings: Partial<ExtensionSettings> = {}, path = '/') {
  window.history.replaceState({}, '', path);
  document.body.innerHTML = html;
  engine = new Engine(document);
  engine.start({ ...DEFAULT_SETTINGS, ...settings });
  await settle();
}

/** Whether each feed child is marked. */
const marks = () => Array.from(document.getElementById('feed')!.children, (el) => el.hasAttribute('data-clarity'));

/** Which children are marked, and the reasons as the popup would get them over GET_STATS. */
function check(expected: (string | null)[], others: string[] = []) {
  expect(marks()).toEqual(expected.map(Boolean));
  const counts: Record<string, number> = {};
  for (const reason of [...expected, ...others]) if (reason) counts[reason] = (counts[reason] ?? 0) + 1;
  expect(engine.stats().counts).toEqual(counts);
}

const unitHtml = (html: string) => {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  return holder.firstElementChild!.innerHTML;
};

afterEach(() => {
  engine.stop();
  document.querySelectorAll('[data-clarity]').forEach((el) => el.removeAttribute('data-clarity'));
  document.body.innerHTML = '';
});

describe('sponsored detection', () => {
  it('reads a label referenced from outside the post', async () => {
    await run(feed(post({ labelledBy: 'l1' }) + post({ labelledBy: 'l2' })) + '<div hidden><span id="l1">Sponsored</span><span id="l2">2 h</span></div>');
    check(['removeSponsored', null]);
  });

  it('retries when the label target appears later', async () => {
    await run(feed(post({ labelledBy: 'late' }) + post()));
    check([null, null]);
    document.body.insertAdjacentHTML('beforeend', '<span id="late">Sponsored</span>');
    await settle();
    check(['removeSponsored', null]);
  });

  it('notices a label target whose text changes', async () => {
    await run(feed(post({ labelledBy: 't' }) + post()) + '<span id="t">2 h</span>');
    document.getElementById('t')!.textContent = 'Sponsored';
    await settle();
    expect(marks()[0]).toBe(true);
    expect(engine.stats().counts).toEqual({ removeSponsored: 1 });
  });

  it('reads aria-label and /ads/about links in the header', async () => {
    await run(
      feed(
        post({ metaHtml: '<span aria-label="Sponsored"></span>' }) +
          post({ metaHtml: '<span>x</span></a><a href="/ads/about/?x"><span>i</span>' })
      )
    );
    check(['removeSponsored', 'removeSponsored']);
  });

  it('rebuilds scrambled text, skipping decoys and following flex order', async () => {
    const hidden = '<span style="display: none">x</span>';
    const scrambled = `<span style="display: flex">${['p', 'S', 'o', 'n', 's', 'o', 'r', 'e', 'd']
      .map((letter, i) => `<b style="order: ${[2, 1, 3, 4, 5, 6, 7, 8, 9][i]}">${letter}</b>${hidden}`)
      .join('')}<b style="position: absolute">q</b></span>`;
    await run(feed(post({ metaHtml: scrambled }) + post({ metaHtml: '<b>Spon</b><b style="display:none">x</b>' })));
    check(['removeSponsored', null]);
  });

  it('ignores zero-width characters and full-width forms', async () => {
    await run(feed(post({ meta: 'Spon\u200bsor\u200ded ·' }) + post({ meta: 'Ｓｐｏｎｓｏｒｅｄ' })));
    check(['removeSponsored', 'removeSponsored']);
  });

  it.each(Object.entries(LANGUAGES))('matches %s', async (_code, labels) => {
    await run(feed(labels.sponsored.map((word) => post({ meta: word })).join('') + post()));
    check([...labels.sponsored.map(() => 'removeSponsored'), null]);
  });

  it.each([
    ['the message', post({ message: 'Sponsored' })],
    ['a longer header sentence', post({ meta: 'Sponsored by my cat' })],
    ['the author name', post({ author: 'Sponsored' })],
    ['an attached card', post({ extra: '<a href="https://example.com"><span>Sponsored</span></a><a href="#">Learn More</a>' })],
    ['a comment', post()],
  ])('leaves a post alone when the word is only in %s', async (_where, html) => {
    await run(feed(html + post()));
    check([null, null]);
  });
});

describe('suggested posts', () => {
  it('uses the header label', async () => {
    await run(feed(post({ headerText: 'Suggested for you' }) + post()));
    check(['removeSuggested', null]);
  });

  it('uses a Follow button in the top header only', async () => {
    const shared = post({ extra: '<div><div data-ad-rendering-role="profile_name"><h4><a href="/p">Page</a><div role="button">Follow</div></h4></div></div>' });
    await run(
      feed(
        post({ follow: 'Follow' }) +
          post({ follow: 'Follow', group: true }) +
          shared +
          post({ message: 'Follow', extra: '<div role="button">Follow</div>' })
      )
    );
    check(['removeSuggested', null, null, null]);
  });

  it('ignores Follow away from the home feed', async () => {
    await run(feed(post({ follow: 'Follow' }) + post()), {}, '/some.page');
    check([null, null]);
  });
});

describe('modules', () => {
  it('finds people, reels and group suggestions', async () => {
    await run(stories() + feed(peopleYouMayKnow() + reels() + groupCarousel() + post()));
    check(['removePeopleYouMayKnow', 'removeReels', 'removeGroupSuggestions', null], ['removeStories']);
    expect(document.getElementById('stories')!.getAttribute('data-clarity')).toBe('');
    expect(engine.stats().total).toBe(4);
  });

  it('keeps a post that mentions them', async () => {
    const chatter = '<a href="/reel/1">a</a><a href="/reel/2">b</a><a href="/friends/1">c</a><a href="/friends/2">d</a>';
    await run(feed(post({ message: 'People you may know', extra: chatter }) + post()));
    check([null, null]);
  });

  it('hides only the sponsored block of the right column', async () => {
    const column = `<div role="complementary"><div id="column"><div id="ads"><h3>Sponsored</h3><a href="https://l.facebook.com/l.php?u=x">Ad</a></div>
      <div id="birthdays"><h3>Birthdays</h3><a href="/events/birthdays/">Sam</a></div><div><h3>Contacts</h3></div></div></div>`;
    await run(feed(post()) + column);
    const marked = Array.from(document.querySelectorAll('[data-clarity]'), (el) => el.id);
    expect(marked).toEqual(['ads']);
  });

  it('hides sponsored search results and marketplace cards', async () => {
    await run(feed(post({ meta: 'Sponsored' }) + post()), {}, '/search/top/');
    check(['removeSearchAds', null]);
    engine.stop();
    const card = (id: string, label: string) => `<div id="${id}"><a href="/marketplace/item/1/"><img alt=""><span>${label}</span></a></div>`;
    await run(`<div role="main"><div>${card('a', 'Sponsored')}${card('b', 'Bike')}</div></div>`, {}, '/marketplace/');
    expect(Array.from(document.querySelectorAll('[data-clarity]'), (el) => el.id)).toEqual(['a']);
  });
});

describe('life cycle', () => {
  it('keeps a skeleton pending until the ad fills it', async () => {
    await run(feed(skeleton() + post()));
    check([null, null]);
    document.getElementById('feed')!.children[0].innerHTML = unitHtml(post({ meta: 'Sponsored' }));
    await settle();
    check(['removeSponsored', null]);
  });

  it('clears the mark when a node is recycled', async () => {
    await run(feed(post({ meta: 'Sponsored' }) + post()));
    const child = document.getElementById('feed')!.children[0];
    child.querySelector('.meta')!.textContent = '3 h';
    await settle();
    check([null, null]);
    child.innerHTML = unitHtml(post({ meta: 'Sponsored' }));
    await settle();
    expect(marks()[0]).toBe(true);
    expect(engine.stats().counts).toEqual({ removeSponsored: 1 });
    child.innerHTML = '<div style="height: 200px"></div>';
    await settle();
    expect(marks()[0]).toBe(false);
  });

  it('follows settings live, including master off and reveal', async () => {
    await run(stories() + feed(post({ meta: 'Sponsored' }) + post({ follow: 'Follow' })));
    engine.apply({ ...DEFAULT_SETTINGS, removeSponsored: false });
    await settle();
    check([null, 'removeSuggested'], ['removeStories']);
    engine.apply({ ...DEFAULT_SETTINGS, revealHidden: true });
    await settle();
    expect(document.documentElement.hasAttribute('data-clarity-reveal')).toBe(true);
    engine.apply({ ...DEFAULT_SETTINGS, cleanMode: false, revealHidden: true });
    expect(document.querySelectorAll('[data-clarity]')).toHaveLength(0);
    expect(document.documentElement.hasAttribute('data-clarity-reveal')).toBe(false);
    expect(engine.stats().total).toBe(0);
  });

  it('works without a feed heading and with a single post', async () => {
    await run(`<div role="main"><div id="feed">${post({ meta: 'Sponsored' })}</div></div>`);
    expect(document.querySelectorAll('[data-clarity]')).toHaveLength(1);
    expect(document.querySelector('[data-clarity]')!.closest('#feed')).not.toBeNull();
    expect(document.querySelector('[role="main"][data-clarity], #feed[data-clarity]')).toBeNull();
  });

  it('finds the feed by its units when the heading is in another language', async () => {
    await run(feed(post({ meta: 'Bersponsor' }) + post(), 'Tajuk'));
    check(['removeSponsored', null]);
  });

  it('survives the feed being replaced', async () => {
    await run(feed(post() + post()));
    document.body.innerHTML = feed(post({ meta: 'Sponsored' }) + post());
    await settle();
    check(['removeSponsored', null]);
  });
});

describe('muted words', () => {
  const cases: [string, string, boolean][] = [
    ['cafe', 'Un CAFÉ noir', true],
    ['cat', 'concatenate', false],
    ['dien', 'điện thoại mới', true],
    ['猫', '我的猫咪', true],
    ['แมว', 'รูปแมวน่ารัก', true],
    ['c++', 'I love C++ a lot', true],
  ];
  it.each(cases)('%s in "%s": %s', async (word, message, hidden) => {
    await run(feed(post({ message }) + post()), { mutedWords: [word] });
    check([hidden ? 'mutedWord' : null, null]);
  });

  it('only reads post messages', async () => {
    await run(feed(post({ author: 'Zebra' }) + post()), { mutedWords: ['zebra', 'Sam'] });
    check([null, null]);
  });
});

describe('live structure', () => {
  const two = (first: string, second = '2 h') => sprite(chain('a', first) + chain('b', second));
  const pair = feed(livePost({ label: 'a' }) + livePost({ label: 'b' }));

  it('follows a 13-hop chain to "Ad" and leaves a time alone', async () => {
    await run(pair + two('Ad'));
    check(['removeSponsored', null]);
  });

  it.each(Object.entries(LANGUAGES))('reads the short ad label for %s', async (_code, labels) => {
    const words = labels.ad;
    await run(
      feed(words.map((_, i) => livePost({ label: `w${i}` })).join('') + livePost({ label: 'time' })) +
        sprite(words.map((word, i) => chain(`w${i}`, word, 3)).join('') + chain('time', '2 h'))
    );
    check([...words.map(() => 'removeSponsored'), null]);
  });

  it('stops on a loop', async () => {
    await run(pair + sprite('<svg id="a"><use xlink:href="#a2"></use></svg><svg id="a2"><use xlink:href="#a"></use></svg>' + chain('b', 'Ad')));
    check([null, 'removeSponsored']);
  });

  it('retries when the target, or the end of the chain, appears later', async () => {
    await run(pair + sprite('<svg id="a"><use xlink:href="#later"></use></svg>'));
    check([null, null]);
    document.getElementById('sprite')!.insertAdjacentHTML('beforeend', chain('b', 'Ad'));
    await settle();
    check([null, 'removeSponsored']);
    document.getElementById('sprite')!.insertAdjacentHTML('beforeend', chain('later', 'Ad'));
    await settle();
    check(['removeSponsored', 'removeSponsored']);
  });

  it('follows ids that are rewritten, replaced or re-pointed', async () => {
    await run(pair + two('2 h'));
    document.getElementById('a-t')!.textContent = 'Ad';
    await settle();
    check(['removeSponsored', null]);
    document.getElementById('a-12')!.outerHTML = '<svg id="a-12"><text>3 h</text></svg>';
    await settle();
    check([null, null]);
    document.getElementById('sprite')!.insertAdjacentHTML('beforeend', chain('c', 'Ad'));
    document.querySelector('#feed use')!.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#c');
    await settle();
    check(['removeSponsored', null]);
  });

  it('releases a node recycled from an ad to a friend', async () => {
    await run(pair + two('Ad'));
    const holder = document.createElement('div');
    holder.innerHTML = livePost({ label: 'b', author: 'A friend' });
    document.getElementById('feed')!.children[0].innerHTML = holder.firstElementChild!.innerHTML;
    await settle();
    check([null, null]);
  });

  it('still reads the outside aria-labelledby span', async () => {
    const html = livePost({ label: 'none' }).replace('<svg width="30"', '<span aria-labelledby="s"></span><svg width="30"');
    await run(feed(html + livePost({ label: 'b' })) + sprite('<span id="s">Ad</span>' + chain('b', '2 h')));
    check(['removeSponsored', null]);
  });

  it('keeps a friend named Ad, a post that says Ad, and an inner shared ad label', async () => {
    const shared = `<div><div data-ad-rendering-role="profile_name"><h4><a href="/shop">Shop</a></h4></div><a role="link" href="/?y"><svg><use xlink:href="#a"></use></svg></a></div>`;
    await run(
      feed(
        livePost({ label: 'b', author: 'Ad' }) +
          livePost({ label: 'b', message: 'Ad', extra: '<span>Ad</span><a href="/x" aria-label="Ad">Ad</a>' }) +
          livePost({ label: 'b', extra: shared })
      ) + two('Ad')
    );
    check([null, null, null]);
  });

  it('keeps a lone friend post that shares an ad when the heading is unknown', async () => {
    const shared = `<div><div data-ad-rendering-role="profile_name"><h4><a href="/shop">Shop</a></h4></div><a href="/?y"><svg><use xlink:href="#a"></use></svg></a></div>`;
    await run(feed(livePost({ label: 'b', extra: shared }), 'Tajuk') + two('Ad'));
    expect(document.querySelectorAll('[data-clarity]')).toHaveLength(0);
  });

  it('counts Follow as suggested and Join as an unjoined group, on the home feed', async () => {
    const posts = feed(
      livePost({ label: 'b', follow: 'Follow' }) +
        livePost({ label: 'b', join: 'Join', group: true }) +
        livePost({ label: 'b', follow: 'Follow', group: true }) +
        livePost({ label: 'b', message: 'Join', extra: '<div role="button">Join</div>' })
    );
    await run(posts + two('2 h'));
    check(['removeSuggested', 'removeUnjoinedGroups', null, null]);
    engine.stop();
    await run(posts + two('2 h'), {}, '/groups/123/');
    check([null, null, null, null]);
  });

  it('needs no cta to call something an ad, and a cta alone is not one', async () => {
    await run(
      feed(livePost({ label: 'a' }) + livePost({ label: 'b', cta: true })) + two('Ad', 'a day ago')
    );
    check(['removeSponsored', null]);
  });

  it('finds the feed without a known heading, and never hides a list of posts', async () => {
    await run(feed(livePost({ label: 'a' }) + livePost({ label: 'b' }), 'Tajuk') + two('Ad'));
    check(['removeSponsored', null]);
    expect(document.querySelectorAll('[data-clarity]')).toHaveLength(1);
  });

  it('picks up posts that stream in', async () => {
    await run(feed('') + sprite(''));
    document.getElementById('sprite')!.innerHTML = chain('a', 'Ad') + chain('b', '2 h');
    for (const label of ['b', 'a', 'b']) document.getElementById('feed')!.insertAdjacentHTML('beforeend', livePost({ label }));
    await settle();
    check([null, 'removeSponsored', null]);
  });

  it.each(['a week ago', 'a month ago', 'last year', 'Last month', 'một tuần trước', 'hace una semana'])(
    'treats the unknown label "%s" as not an ad, even beside a cta, and checks it again',
    async (text) => {
      await run(feed(livePost({ label: 'a', cta: true }) + livePost({ label: 'b' })) + two(text));
      check([null, null]);
      document.getElementById('a-t')!.textContent = 'Ad';
      await settle();
      check(['removeSponsored', null]);
    }
  );

  it('waits for a time slot that has no <use> yet', async () => {
    await run(feed(livePost({ label: 'a', cta: true }).replace('<use xlink:href="#a"></use>', '') + livePost({ label: 'b' })) + two('Ad'));
    check([null, null]);
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    document.querySelector('#feed svg[width="30"]')!.append(use);
    await settle();
    check([null, null]);
    use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#a');
    await settle();
    check(['removeSponsored', null]);
  });
});

describe('review regressions', () => {
  const inner = (label: string) =>
    `<div><div data-ad-rendering-role="profile_name"><h4><a href="/shop">Shop</a></h4></div><a role="link" href="/?y"><svg><use xlink:href="#${label}"></use></svg></a><div aria-haspopup="menu"></div></div>`;
  /** A friend's post whose own author heading carries no profile_name. */
  const plain = (extra: string) =>
    livePost({ label: 'b', extra }).replace(' data-ad-rendering-role="profile_name"', '');

  it('1: does not take a shared ad author for the outer author', async () => {
    const noMessage = plain(inner('a')).replace(/<div data-ad-rendering-role="story_message">.*?<\/div>/, '');
    await run(feed(plain(inner('a')) + noMessage) + sprite(chain('a', 'Ad') + chain('b', '2 h')));
    check([null, null]);
  });

  it('2: never treats a post with a message or a Like button as a module', async () => {
    const reelsInside = '<a href="/reel/1">a</a><a href="/reel/2">b</a><h3>Reels</h3>';
    const bare = plain(reelsInside).replace(/<div data-ad-rendering-role="(story_message|like_button)".*?<\/div>/g, '');
    await run(feed(plain(reelsInside) + bare) + sprite(chain('b', '2 h')));
    check([null, null]);
  });

  it('3: leaves nothing that can hide a reused node once cleaning is off', async () => {
    await run(feed(post({ meta: 'Sponsored' }) + post()));
    const root = document.documentElement;
    expect(root.hasAttribute('data-clarity-enabled')).toBe(true);
    const list = document.getElementById('feed')!;
    const child = list.firstElementChild!;
    child.remove();
    engine.apply({ ...DEFAULT_SETTINGS, cleanMode: false });
    expect(root.hasAttribute('data-clarity-enabled')).toBe(false);
    child.innerHTML = unitHtml(post());
    list.prepend(child);
    engine.apply(DEFAULT_SETTINGS);
    await settle();
    check([null, null]);
  });

  it('4: recovers from having picked a neighbour of the feed', async () => {
    const empty = '<div class="child"><div></div></div>';
    await run(`<div role="main"><div><h3>Feed posts</h3><div>${empty}${empty}</div><div id="feed"></div></div></div>`);
    const list = document.getElementById('feed')!;
    list.insertAdjacentHTML('beforeend', empty + empty + empty);
    await settle();
    list.children[0].innerHTML = unitHtml(post({ meta: 'Sponsored' }));
    await settle();
    check(['removeSponsored', null, null]);
  });

  it('4: switches once the posts turn out to be next door', async () => {
    const empty = '<div class="child"><div></div></div>';
    await run(`<div role="main"><div><h3>Feed posts</h3><div>${empty}${empty}${empty}</div><div id="feed">${empty}</div></div></div>`);
    document.getElementById('feed')!.children[0].innerHTML = unitHtml(livePost({ label: 'a' }));
    document.body.insertAdjacentHTML('beforeend', sprite(chain('a', 'Ad')));
    await settle();
    check(['removeSponsored']);
  });

  it('5: reacts when only an attribute completes or undoes a header', async () => {
    const pending = livePost({ label: 'a' })
      .replace(' data-ad-rendering-role="profile_name"', ' id="who"')
      .replace('<h4>', '<div>')
      .replace('</h4>', '</div>');
    await run(feed(pending + livePost({ label: 'b' })) + sprite(chain('a', 'Ad') + chain('b', '2 h')));
    check([null, null]);
    const who = document.getElementById('who')!;
    who.setAttribute('data-ad-rendering-role', 'profile_name');
    await settle();
    check(['removeSponsored', null]);
    who.removeAttribute('data-ad-rendering-role');
    await settle();
    check([null, null]);
  });

  it('6: does not look up every known id when something unrelated changes', async () => {
    const labels = Array.from({ length: 30 }, (_, i) => `p${i}`);
    await run(feed(labels.map((label) => livePost({ label })).join('')) + sprite(labels.map((l) => chain(l, '2 h')).join('')) + '<div id="chat"></div>');
    // Let the first pass over thirty posts finish.
    await vi.waitFor(async () => {
      const spy = vi.spyOn(document, 'getElementById');
      await settle();
      const calls = spy.mock.calls.length;
      spy.mockRestore();
      expect(calls).toBe(0);
    });
    const lookups = vi.spyOn(document, 'getElementById');
    for (let i = 0; i < 5; i++) {
      document.querySelector('#chat')!.insertAdjacentHTML('beforeend', '<p><span>hi</span></p>');
      await settle();
    }
    // querySelector above is the test's; any getElementById is the engine's.
    expect(lookups.mock.calls.length).toBe(0);
    lookups.mockRestore();
    document.getElementById('p3-12')!.outerHTML = '<svg id="p3-12"><text>Ad</text></svg>';
    await settle();
    expect(engine.stats().counts).toEqual({ removeSponsored: 1 });
  });

  it('7: does not search again for a feed that was not there', async () => {
    await run('<div role="main"><div id="chat"><h3>Chats</h3></div></div>', {}, '/messages/');
    const searches = vi.spyOn(document, 'querySelectorAll');
    for (let i = 0; i < 5; i++) {
      document.getElementById('chat')!.insertAdjacentHTML('beforeend', '<p><span>hi</span></p>');
      await settle();
    }
    expect(searches.mock.calls.length).toBe(0);
    searches.mockRestore();
    document.getElementById('chat')!.insertAdjacentHTML('beforeend', `<div id="feed">${post({ meta: 'Sponsored' })}${post()}</div>`);
    await settle();
    check(['removeSponsored', null]);
  });

  it('10: keeps the reason out of the page', async () => {
    await run(feed(post({ message: 'zebra' }) + post()), { mutedWords: ['zebra'] });
    expect(document.getElementById('feed')!.children[0].getAttribute('data-clarity')).toBe('');
    expect(document.body.innerHTML).not.toContain('mutedWord');
    check(['mutedWord', null]);
  });
});
