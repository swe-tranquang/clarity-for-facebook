// Scripted paths a person takes; each step is [action, value, pause in ms] and the same rules are checked.
const step = (type, x = 0.5, pause = 300) => [type, x, pause];
const config = { seed: 7, lang: 'en', lateRate: 0, domFirst: false, ariaHidden: true, keepHome: false, firstReelAd: false };
const journey = (name, steps, more = {}) => ({ name, seed: 0, start: more.start ?? '/', config: { ...config, ...more.config }, settings: more.settings, steps });
const browse = [step('load'), step('scroll', 0.9), step('scroll', 0.9), step('load'), step('scroll', 0.9, 500)];
const down = step('scroll', 0.9);

export const JOURNEYS = [
  journey('photo-and-close', [...browse, step('photo', 0.5, 600), step('close', 0.5, 800), step('scroll', 0.1), step('scroll', 0.1)]),
  journey('photo-and-back-dom-first', [...browse, step('photo', 0.5, 600), step('back', 0.5, 800)], { config: { domFirst: true } }),
  journey('photo-while-loading', [...browse, step('photo'), step('load'), step('load', 0.5, 600), step('close', 0.5, 800)]),
  journey('post-dialog', [...browse, step('post', 0.5, 600), step('close', 0.5, 800)]),
  journey('story', [step('story', 0.5, 600), step('close', 0.5, 800), down]),
  journey('groups-feed-post-dialog', [...browse, step('post', 0.5, 600), step('load', 0.5, 500), step('close', 0.5, 800)], { start: '/groups/feed/' }),
  journey('groups-feed-photo', [...browse, step('photo', 0.5, 600), step('close', 0.5, 800)], { start: '/groups/feed/' }),
  journey('home-groups-home', [...browse, step('groups', 0.5, 600), ...browse, step('back', 0.5, 800), step('forward', 0.5, 600), step('home', 0.5, 800)]),
  journey('group-page-and-back', [...browse, step('groupPage', 0.5, 600), down, step('back', 0.5, 900)]),
  journey('profile-and-back', [...browse, step('profile', 0.5, 600), down, step('back', 0.5, 900)]),
  journey('friends', [step('friends', 0.5, 800), down, step('home', 0.5, 800)], { settings: { removeFriendRequests: true } }),
  journey('friends-default', [down, down], { start: '/friends' }),
  journey('friend-requests-directly', [down], { start: '/friends/requests/', settings: { removeFriendRequests: true } }),
  journey('search', [...browse, step('search', 0.5, 700), down, step('back', 0.5, 900)]),
  journey('search-photo', [step('photo', 0.5, 600), step('close', 0.5, 800)], { start: '/search/top/?q=x' }),
  journey('marketplace', [step('marketplace', 0.5, 800), down, step('back', 0.5, 800)]),
  journey('home-click-refresh', [...browse, step('home', 0.5, 800), down, step('home', 0.5, 800)]),
  journey('long-scroll-virtualised', [...browse, ...browse, step('virtualise'), step('jump', 0.1, 500), step('jump', 0.1, 500), step('virtualise'), step('jump', 0.9, 600)]),
  journey('node-reuse', [down, ...Array.from({ length: 12 }, (_, i) => step('reuse', (i * 0.29) % 1, 150))]),
  journey('rerendered-headers', [...browse, ...Array.from({ length: 12 }, (_, i) => step('header', (i * 0.37) % 1, 100))]),
  journey('late-labels', [...browse, ...browse, down], { config: { lateRate: 0.6, seed: 11 } }),
  journey('resize', [...browse, step('resize', 0.9), step('resize', 0.1), down]),
  journey('master-off-on', [...browse, step('set', { cleanMode: false }, 600), down, step('set', { cleanMode: true }, 600), down]),
  journey('filters-off-on', [...browse, step('set', { removeSuggested: false }, 500), step('set', { removeSuggested: true }, 500), step('set', { removeSponsored: false }, 500), step('set', { removeSponsored: true }, 500)]),
  journey('reveal-off-on', [...browse, step('set', { revealHidden: true }, 500), step('set', { revealHidden: false }, 600)]),
  journey('reels-from-home-and-back', [...browse, step('reels', 0.5, 800), step('reelNext', 0.1, 900), step('reelNext', 0.1, 900), step('back', 0.5, 900)]),
  journey('reels-home-kept-underneath', [step('reels', 0.5, 800), ...Array.from({ length: 10 }, () => step('reelNext', 0.1, 900))], { config: { keepHome: true, seed: 3 } }),
  journey('reels-next-button', Array.from({ length: 12 }, () => step('reelButton', 'Next Card', 900)), { start: '/reel/1001/', config: { seed: 3 } }),
  journey('reels-arrow-keys', [...Array.from({ length: 10 }, () => step('key', 'ArrowDown', 900)), ...Array.from({ length: 4 }, () => step('key', 'ArrowUp', 900))], { start: '/reel/1001/', config: { seed: 5 } }),
  journey('reels-wheel', Array.from({ length: 12 }, () => step('wheel', 500, 700)), { start: '/reel/1001/', config: { seed: 9 } }),
  journey('reels-first-is-ad', [step('reelButton', 'Next Card', 900), step('reelButton', 'Previous Card', 900), step('reelNext', 0.1, 900)], { start: '/reel/1001/', config: { firstReelAd: true } }),
  journey('reels-blocked', [step('set', { blockReelsPage: true }, 600), step('home', 0.5, 700), step('back', 0.5, 600), step('set', { blockReelsPage: false }, 500)], { start: '/reel/1001/' }),
  journey('unknown-language', [...browse, step('photo', 0.5, 600), step('close', 0.5, 600), step('groups', 0.5, 600), step('friends', 0.5, 600)], { config: { lang: 'xx' } }),
  journey('vietnamese', [...browse, step('photo', 0.5, 600), step('close', 0.5, 600), step('groups', 0.5, 600)], { config: { lang: 'vi' } }),
];
