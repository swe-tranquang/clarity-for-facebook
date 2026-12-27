// Synthetic markup shaped like a Facebook feed. No real page content.
let nextPos = 0;

export interface PostOptions {
  author?: string;
  group?: boolean;
  follow?: string;
  /** Plain text of the header's time link. */
  meta?: string;
  /** id of an element that labels the header's time link. */
  labelledBy?: string;
  metaHtml?: string;
  headerText?: string;
  message?: string;
  extra?: string;
  id?: string;
}

export function post(options: PostOptions = {}): string {
  const { author = 'Alex Doe', group, follow, meta = '2 h', labelledBy, metaHtml, headerText, message, extra = '' } = options;
  const profile = group ? '/groups/123/' : '/alex.doe';
  const label = metaHtml ?? (labelledBy ? `<span aria-labelledby="${labelledBy}"></span>` : meta);
  nextPos += 1;
  return `<div class="child"><div><div aria-posinset="${nextPos}" role="article"${options.id ? ` id="${options.id}"` : ''}>
    <div class="header">
      <a role="link" href="/alex.doe" aria-label="${author}"><img alt=""></a>
      <div data-ad-rendering-role="profile_name"><h4><a role="link" href="${profile}"><span>${author}</span></a>
        ${follow ? `<span>·</span><div role="button"><span>${follow}</span></div>` : ''}</h4></div>
      ${group ? '<a role="link" href="/groups/123/user/9/"><span>Sam Roe</span></a>' : ''}
      ${headerText ? `<span>${headerText}</span>` : ''}
      <a role="link" class="meta" href="/?x=1">${label}</a>
      <div role="button" aria-haspopup="menu" aria-label="Actions"></div>
    </div>
    <div data-ad-rendering-role="story_message">${message ?? 'A perfectly ordinary update about the weekend.'}</div>
    ${extra}
    <div><div data-ad-rendering-role="like_button" role="button">Like</div></div>
    <ul><li role="article"><span>Sam Roe</span> <span>Sponsored</span> <div role="button">Follow</div></li></ul>
  </div></div></div>`;
}

const module = (inner: string) => {
  nextPos += 1;
  return `<div class="child"><div><div aria-posinset="${nextPos}">${inner}</div></div></div>`;
};

const links = (count: number, path: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => `<a href="${path(i)}">Item ${i}</a>`).join('');

export const peopleYouMayKnow = (heading = 'People you may know') =>
  module(`<div role="region" aria-label="${heading}"><h3>${heading}</h3>${links(3, (i) => `/friends/${i}/`)}</div>`);

export const reels = () => module(`<div role="region" aria-label="Reels"><h3>Reels</h3>${links(3, (i) => `/reel/${i}`)}</div>`);

export const groupCarousel = () => module(`${links(3, (i) => `/groups/${i}/`)}<a href="/groups/discover/">More</a>`);

export const skeleton = () => module('<div aria-hidden="true">Facebook Facebook Facebook</div>');

export const stories = (label = 'Stories') => `<div role="region" aria-label="${label}" id="stories"><a href="/stories/1">One</a></div>`;

export const feed = (units: string, heading = 'Feed posts') =>
  `<div role="main"><div><h3>${heading}</h3><div aria-hidden="true"></div><div id="feed">${units}</div></div></div>`;

export const page = (body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>feed</title></head><body>${body}</body></html>`;

export interface LiveOptions {
  author?: string;
  /** id that the time slot's <use> points at; see chain(). */
  label: string;
  follow?: string;
  join?: string;
  group?: boolean;
  message?: string;
  extra?: string;
  cta?: boolean;
}

/** The structure seen on live Facebook: no aria-posinset, and the time or "Ad" drawn through <svg><use>. */
export function livePost(options: LiveOptions): string {
  const { author = 'Alex Doe', label, follow, join, group, message, extra = '', cta } = options;
  const button = follow ?? join;
  return `<div class="child"><div><div>
    <div class="header">
      <a role="link" href="/alex.doe" aria-label="${author}"><svg width="4" height="4"></svg></a>
      <div data-ad-rendering-role="profile_name"><h4><a role="link" href="${group ? '/groups/123/' : '/alex.doe'}"><span>${author}</span></a>
        ${button ? `<span>·</span><div role="button"><span>${button}</span></div>` : ''}</h4></div>
      ${group ? '<a role="link" href="/groups/123/user/9/"><span>Sam Roe</span></a>' : ''}
      <span><a role="link" href="/?x=1">\u2060${slot(label)}</a></span>
      <div role="button" aria-haspopup="menu" aria-label="Actions"></div>
    </div>
    <div data-ad-rendering-role="story_message">${message ?? 'A perfectly ordinary update about the weekend.'}</div>
    ${extra}
    ${cta ? '<div data-ad-rendering-role="cta-SHOP_NOW" role="button">Shop now</div>' : ''}
    <div><div data-ad-rendering-role="like_button" role="button">Like</div></div>
  </div></div></div>`;
}

export const slot = (id: string) => `<svg width="30" height="12"><use xlink:href="#${id}"></use></svg>`;

/** `hops` elements, each pointing at the next, the last holding the text. */
export function chain(id: string, text: string, hops = 13): string {
  return Array.from({ length: hops }, (_, i) => {
    const own = i ? `${id}-${i}` : id;
    const inner =
      i === hops - 1 ? `<text id="${id}-t">\u2060${text}</text>` : `<use xlink:href="#${id}-${i + 1}"></use>`;
    return `<svg id="${own}">${inner}</svg>`;
  }).join('');
}

export const sprite = (content: string) => `<div id="sprite" style="height: 0; overflow: hidden">${content}</div>`;

/** /groups/feed/: a role=feed whose children are a small label, the posts, then empty placeholders. */
export const groupsFeed = (posts: string) =>
  `<div role="main"><div role="feed" id="feed"><div><span>Recent activity</span></div>${posts}<div><div></div></div></div></div>`;

export const publicGroupPost = (label = 'Suggested post from a public group') =>
  livePost({ label: 'b', group: true }).replace('<div class="header">', `<span>${label}</span><div class="header">`);

const cards = (count: number, action: string) =>
  Array.from({ length: count }, (_, i) => `<div><a href="/person.${i}/">Person ${i}</a><div role="button">${action}</div></div>`).join('');

export const friendSection = (id: string, heading: string, seeAll: string, action: string) =>
  `<div id="${id}"><div><h2>${heading}</h2><a href="${seeAll}">See all</a></div><div>${cards(3, action)}</div></div>`;

export const friendsPage = (sections: string) =>
  `<div role="main"><div><div id="column">${sections}<div id="birthdays"><span>Birthdays</span></div></div></div></div>`;

export interface ReelOptions {
  author?: string;
  /** The word beside the author: "Ad" for an ad, "Follow" otherwise. */
  side?: string;
  caption?: string;
  badge?: boolean;
}

// Live, the author's links, the label and the caption share one box.
export const reel = ({ author = 'Alex Doe', side = 'Follow', caption = 'A walk by the river', badge }: ReelOptions = {}) =>
  `<div><div><video></video><div class="author">
    <a href="/profile.php?id=1"><svg></svg></a>
    <div><a href="/profile.php?id=1">${author}</a>${badge ? '<div role="button"><svg><title>Verified</title></svg></div>' : ''}</div>
    <div><span>${side}</span></div>
    <div dir="auto"><span>${caption}</span></div>
  </div></div></div>`;

export const reelsViewer = (cards: string) =>
  `<div role="main"><div id="feed" style="overflow-y: scroll; scroll-snap-type: y mandatory">${cards}</div></div>`;

/** An ad someone shared, as drawn inside their post: a name and a linked label, but no "..." button. */
export const sharedAd = `<div><div data-ad-rendering-role="profile_name"><h4><a href="/shop">Shop</a></h4></div><a href="/?y">${slot('a')}</a></div>`;

/** A post whose own header is not drawn yet: the attachment, and optionally the "..." button. */
export const hydratingShare = (inner: string, menu = false) =>
  `<div class="child"><div><div>${menu ? '<div><div aria-haspopup="menu"></div></div>' : ''}<div>${inner}</div></div></div></div>`;
