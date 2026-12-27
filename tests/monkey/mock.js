// A fake Facebook that keeps its own ground truth in page variables, which content scripts cannot read,
// and checks every painted frame against it. Served as the page's script; all names and text are invented.
(() => {
  const config = window.__config;
  const L = {
    en: { feed: 'Feed posts', follow: 'Follow', join: 'Join', ad: 'Ad', sponsored: 'Sponsored', suggested: 'Suggested for you',
      publicGroup: 'Suggested post from a public group', pymk: 'People you may know', requests: 'Friend requests',
      reels: 'Reels', groups: 'Suggested groups', stories: 'Stories' },
    vi: { feed: 'Bảng tin', follow: 'Theo dõi', join: 'Tham gia', ad: 'Quảng cáo', sponsored: 'Được tài trợ',
      suggested: 'Gợi ý cho bạn', publicGroup: 'Bài viết gợi ý từ nhóm công khai', pymk: 'Những người bạn có thể biết',
      requests: 'Lời mời kết bạn', reels: 'Thước phim', groups: 'Nhóm gợi ý', stories: 'Tin' },
    // An invented language: ads still say "Ad", which every unknown language may fall back to.
    xx: { feed: 'Qazz vlim', follow: 'Zorb', join: 'Vell', ad: 'Ad', sponsored: 'Sponsored', suggested: 'Ploo mivv',
      publicGroup: 'Vell ploo grunn', pymk: 'Mip dorra', requests: 'Kesh dorra', reels: 'Vidd dorra',
      groups: 'Grunn velli', stories: 'Sturr' },
  }[config.lang];
  document.documentElement.lang = config.lang;
  if (config.lang === 'xx') document.documentElement.lang = 'tlh';

  let state = config.seed >>> 0 || 1;
  const rand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(rand() * n);
  const pick = (list) => list[int(list.length)];
  const chance = (p) => rand() < p;

  const SYL = ['ba', 'ko', 'lu', 'mi', 'ne', 'po', 'ra', 'su', 'ti', 'vo', 'ze', 'da', 'fi', 'go', 'hu', 'ja'];
  let names = 0;
  const personName = () => {
    const word = () => pick(SYL) + pick(SYL);
    const cap = (w) => w[0].toUpperCase() + w.slice(1);
    return `${cap(word())} ${cap(word())}${names++}`;
  };
  let uid = 0;
  const nextId = () => `:r${(uid++).toString(36)}:`;

  const make = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };

  // ---------- ground truth ----------
  const records = new Map(); // element -> record
  const guarded = []; // [element, label] that must never be hidden
  let settings = config.settings;
  const violations = new Map();
  const log = [];
  let dirty = 0;
  const touch = () => (dirty += 1);
  let graceUntil = 0;
  let frame = 0;
  const started = performance.now();

  const covered = (r) => {
    const s = settings;
    if (!s.cleanMode || s.revealHidden) return false;
    const home = r.surface === 'home';
    const feedish = ['home', 'groups', 'groupPage', 'profile'].includes(r.surface);
    const k = r.kinds;
    if (r.surface === 'search') return k.has('ad') && s.removeSearchAds;
    if (r.surface === 'marketplace') return k.has('ad') && s.removeMarketplace;
    if (r.surface === 'column') return k.has('ad') && s.removeRightColumnAds;
    if (r.surface === 'friends') return k.has('requests') ? s.removeFriendRequests : k.has('pymk') && s.removePeopleYouMayKnow;
    if (r.surface === 'nav') return (k.has('reelsLink') && s.removeReels) || (k.has('requestsLink') && s.removeFriendRequests) || (k.has('suggestLink') && s.removePeopleYouMayKnow) || (k.has('metaLink') && s.hideMetaAI);
    if (r.surface === 'reels') return k.has('ad') && s.removeSponsored;
    if (k.has('modPymk')) return home && s.removePeopleYouMayKnow;
    if (k.has('modReels')) return home && s.removeReels;
    if (k.has('modGroups')) return home && s.removeGroupSuggestions;
    if (k.has('stories')) return s.removeStories && config.lang !== 'xx';
    return (
      (feedish && k.has('ad') && s.removeSponsored) ||
      (home && (k.has('suggested') || k.has('follow')) && s.removeSuggested) ||
      ((home || r.surface === 'groups') && (k.has('join') || k.has('publicGroup')) && s.removeUnjoinedGroups) ||
      (feedish && k.has('muted') && s.mutedWords.length > 0)
    );
  };

  // ---------- markup ----------
  const sprite = () => document.getElementById('sprite');
  function chain(label, hops) {
    const id = nextId();
    const parts = Array.from({ length: hops }, (_, i) => {
      const own = i ? `${id}-${i}` : id;
      const inner = i === hops - 1 ? `<text>\u2060${label}</text>` : `<use xlink:href="#${id}-${i + 1}"></use>`;
      return `<svg id="${own}">${inner}</svg>`;
    }).join('');
    return { id, html: `<span data-chain="${id}">${parts}</span>` };
  }
  const slot = (id) => `<svg width="30" height="12"><use xlink:href="#${id}"></use></svg>`;
  const badge = () =>
    chance(0.5)
      ? '<div role="button" tabindex="0"><svg width="12" height="12"><title>Verified account</title></svg></div>'
      : '<div role="button" tabindex="0"><span style="position:absolute;width:1px;height:1px;overflow:hidden">Verified account</span></div>';
  const actions = () =>
    `<div style="display:flex;gap:8px"><div data-ad-rendering-role="like_button" role="button">Like</div>
     <div data-ad-rendering-role="comment_button" role="button">Comment</div>
     <div data-ad-rendering-role="share_button" role="button">Share</div></div>`;

  const header = ({ name, href = `/${name.replace(/ /g, '.').toLowerCase()}`, button, hasBadge, groupAuthor, time, lead = '' }) => `
    <div class="header">
      <a role="link" href="${href}" aria-label="${name}"><svg width="24" height="24"></svg></a>
      <div data-ad-rendering-role="profile_name"><h4><a role="link" href="${href}"><span>${name}</span></a>
        ${hasBadge ? badge() : ''}
        ${button ? `<span> · </span><div role="button" tabindex="0"><span>${button}</span></div>` : ''}${lead}</h4></div>
      ${groupAuthor ? `<a role="link" href="${href}user/${int(1e6)}/"><span>${groupAuthor}</span></a>` : ''}
      <span><a role="link" href="/?__cft__=${int(1e6)}">\u2060${slot(time)}</a></span>
      <div role="button" tabindex="0" aria-haspopup="menu" aria-label="Actions">…</div>
    </div>`;

  const sentences = ['A quiet morning by the lake.', 'New shelves are finally up.', 'Lunch was better than expected.', 'The garden is coming back.', 'Anyone free on Saturday?'];
  const wordyText = () => `${L.sponsored}. ${L.ad}. ${L.follow} ${L.suggested} ${L.join} ${L.pymk} Reels`;

  const HOME_KINDS = [
    ['friend', 22], ['page', 7], ['joined', 7], ['badge', 4], ['shareFollow', 3], ['shareJoin', 3], ['shareAd', 3], ['wordy', 3],
    ['reelLinks', 2], ['groupLinks', 2], ['ad', 9], ['adBadge', 3], ['adFollow', 3], ['suggested', 5], ['follow', 7], ['followGroupless', 1],
    ['join', 8], ['publicGroup', 3], ['muted', 3], ['modPymk', 2], ['modReels', 2], ['modGroups', 2], ['joinBadge', 2],
  ];
  const POOL = {
    home: HOME_KINDS,
    groups: [['joined', 30], ['join', 30], ['publicGroup', 8], ['ad', 6], ['shareJoin', 3], ['muted', 3], ['wordy', 3]],
    groupPage: [['joinedSingle', 30], ['ad', 5], ['muted', 3], ['wordy', 3]],
    profile: [['profileFollow', 20], ['friend', 10], ['ad', 3]],
    search: [['friend', 20], ['page', 8], ['ad', 8], ['wordy', 4]],
  };
  const weighted = (pool) => {
    let at = int(pool.reduce((sum, [, w]) => sum + w, 0));
    return pool.find(([, w]) => (at -= w) < 0)[0];
  };

  const links = (n, path) => Array.from({ length: n }, (_, i) => `<a href="${path(i)}" style="display:inline-block;width:90px;height:60px">${personName()}</a>`).join('');

  /** Builds a feed child and its truth; `defer` delivers label text that arrives after the post. */
  function buildPost(surface, forced) {
    const kind = forced ?? weighted(POOL[surface]);
    const kinds = new Set();
    let inner;
    const late = [];
    const spriteParts = [];
    const time = (label, canBeLate) => {
      const c = chain(label, 1 + int(13));
      if (canBeLate && chance(config.lateRate)) late.push(c.html);
      else spriteParts.push(c.html);
      return c.id;
    };
    const name = personName();
    const gid = 100 + int(900);
    const group = () => ({ name: `${personName()} Club`, href: `/groups/${gid}/`, groupAuthor: personName() });
    const body = (text = pick(sentences), extra = '') =>
      `<div data-ad-rendering-role="story_message" dir="auto">${text}</div>${extra}
       <div style="height:${60 + int(240)}px;background:#ddd"></div>${actions()}
       <ul><li><div role="article"><a href="/c.${int(1e6)}">${personName()}</a> <span>${L.sponsored}</span> <div role="button">${L.follow}</div></div></li></ul>`;
    const ago = `${1 + int(20)} h`;
    const cta = chance(0.5) ? '<div data-ad-rendering-role="cta-SHOP_NOW" role="button">Shop now</div>' : '';
    const shared = (opts) => `<div style="border:1px solid #999"><div>${header(opts)}</div><div data-ad-rendering-role="story_message">${pick(sentences)}</div></div>`;

    if (kind.startsWith('mod')) {
      kinds.add(kind);
      if (kind === 'modPymk') inner = `<div role="region" aria-label="${L.pymk}"><h3>${L.pymk}</h3>${links(3, (i) => `/friends/suggestions/?profile_id=${i}`)}</div>`;
      else if (kind === 'modReels') inner = `<div role="region" aria-label="${L.reels}"><h3>${L.reels}</h3>${links(3, () => `/reel/${int(1e6)}`)}</div>`;
      else inner = `${links(3, () => `/groups/${int(1e6)}/`)}<a href="/groups/discover/">More</a>`;
    } else if (kind === 'ad' || kind === 'adBadge' || kind === 'adFollow') {
      kinds.add('ad');
      if (kind === 'adFollow') kinds.add('follow');
      inner = header({ name, time: time(L.ad, true), hasBadge: kind === 'adBadge', button: kind === 'adFollow' ? L.follow : null }) + body(pick(sentences), cta);
    } else if (kind === 'friend' || kind === 'page' || kind === 'profileFollow') {
      inner = header({ name, time: time(ago), button: kind === 'profileFollow' ? L.follow : null }) + body();
    } else if (kind === 'joined') {
      inner = header({ ...group(), time: time(ago) }) + body();
    } else if (kind === 'joinedSingle') {
      inner = header({ name, href: `/groups/55/user/${int(1e6)}/`, time: time(ago) }) + body();
    } else if (kind === 'badge') {
      inner = header({ name, time: time(ago), hasBadge: true }) + body();
    } else if (kind === 'joinBadge') {
      inner = header({ ...group(), time: time(ago), hasBadge: true }) + body();
    } else if (kind === 'shareFollow' || kind === 'shareJoin' || kind === 'shareAd') {
      const nested = kind === 'shareJoin' ? { ...group(), button: L.join, time: time(ago) }
        : kind === 'shareAd' ? { name: personName(), time: time(L.ad) }
        : { name: personName(), button: L.follow, time: time(ago) };
      inner = header({ name, time: time(ago) }) + body(pick(sentences), shared(nested));
    } else if (kind === 'wordy') {
      inner = header({ name, time: time(ago) }) + body(wordyText());
    } else if (kind === 'reelLinks') {
      inner = header({ name, time: time(ago) }) + body(`${pick(sentences)} <a href="/reel/1">one</a> <a href="/reel/2">two</a>`);
    } else if (kind === 'groupLinks') {
      inner = header({ name, time: time(ago) }) + body(`${pick(sentences)} <a href="/groups/1/">g1</a> <a href="/groups/2/">g2</a> <a href="/groups/discover/">d</a>`);
    } else if (kind === 'suggested') {
      kinds.add('suggested');
      inner = `<div><span>${L.suggested}</span></div>` + header({ name, time: time(ago) }) + body();
      // The label sits in the header block, under the name.
      inner = header({ name, time: time(ago) }).replace('<span><a role="link" href="/?', `<span>${L.suggested}</span><span><a role="link" href="/?`) + body();
    } else if (kind === 'follow' || kind === 'followGroupless') {
      kinds.add('follow');
      inner = header({ name, button: L.follow, time: time(ago), hasBadge: chance(0.3) }) + body();
    } else if (kind === 'join') {
      kinds.add('join');
      inner = header({ ...group(), button: L.join, time: time(ago), hasBadge: chance(0.15) }) + body();
    } else if (kind === 'publicGroup') {
      kinds.add('publicGroup');
      kinds.add('join');
      inner = `<span>${L.publicGroup}</span>` + header({ ...group(), button: L.join, time: time(ago) }) + body();
    } else if (kind === 'muted') {
      kinds.add('muted');
      inner = header({ name, time: time(ago) }) + body(`${pick(sentences)} zzqx`);
    }
    // In a language it has no words for, a label-only post cannot be recognised.
    if (config.lang === 'xx') {
      kinds.delete('suggested');
      if (kind === 'publicGroup') kinds.delete('publicGroup');
      kinds.delete('modPymk');
      kinds.delete('modReels');
    }
    const isModule = kind.startsWith('mod');
    const wrap = surface === 'search' ? `<div class="child"><div><div role="article">${inner}</div></div></div>` : `<div class="child"><div><div>${inner}</div></div></div>`;
    const el = make(wrap);
    el.style.cssText = 'border-bottom:8px solid #eee;background:#fff;padding:4px';
    const record = { el, kind, kinds, surface, isModule, late: late.length > 0, spriteParts, lateParts: late };
    return record;
  }

  function insert(parent, before, record) {
    if (record.spriteParts.length) sprite().insertAdjacentHTML('beforeend', record.spriteParts.join(''));
    record.born = frame;
    record.bornPath = location.pathname;
    record.bornOn = current;
    records.set(record.el, record);
    parent.insertBefore(record.el, before);
    deliverLate(record);
  }

  function deliverLate(record) {
    if (!record.late) return;
    setTimeout(() => {
      // Whether the reader could already see it decides whether it may stay for now.
      const box = record.el.getBoundingClientRect();
      record.arrived = frame;
      record.reading = record.el.checkVisibility() && box.height > 0 && box.bottom > 0 && box.top < innerHeight;
      sprite().insertAdjacentHTML('beforeend', record.lateParts.join(''));
      record.late = 'arrived';
    }, 40 + int(500));
  }

  function guard(el, label, surface) {
    guarded.push({ el, label, surface });
    return el;
  }

  // ---------- surfaces ----------
  const surfaces = {};
  let current = null;
  const stage = () => document.getElementById('surfaces');
  const KEPT = new Set(['home', 'groups', 'friends']);

  function fill(surface, list, before, n) {
    for (let i = 0; i < n; i++) insert(list, before, buildPost(surface));
  }

  function loadMore(surface) {
    const s = surfaces[surface];
    if (!s || s.loading || !s.list || s.count > 120) return;
    s.loading = true;
    const spinner = make('<div class="child"><div style="height:120px" aria-hidden="true"></div></div>');
    s.list.insertBefore(spinner, s.tail);
    setTimeout(() => {
      const n = 1 + int(4);
      s.count += n;
      // Either the placeholder is filled in place or the posts arrive beside it.
      if (chance(0.5)) {
        const record = buildPost(surface);
        if (record.spriteParts.length) sprite().insertAdjacentHTML('beforeend', record.spriteParts.join(''));
        spinner.removeAttribute('class');
        spinner.style.cssText = record.el.style.cssText;
        spinner.replaceChildren(...record.el.childNodes);
        record.el = spinner;
        record.born = frame;
        records.set(spinner, record);
        deliverLate(record);
      } else spinner.remove();
      fill(surface, s.list, s.tail, n);
      s.loading = false;
    }, 30 + int(250));
  }

  function friendsSection(kind) {
    const requests = kind === 'requests';
    const n = requests ? 8 : 30;
    const href = requests ? '/friends/requests/' : '/friends/suggestions/';
    const cards = Array.from({ length: n }, (_, i) => `<div style="display:inline-block;width:170px;height:190px;border:1px solid #ccc">
      <a href="${href}?profile_id=${i}">${personName()}</a>
      <div role="button" tabindex="0">${requests ? 'Confirm' : 'Add friend'}</div><div role="button" tabindex="0">${requests ? 'Delete' : 'Remove'}</div></div>`).join('');
    const el = make(`<div><div><h2>${requests ? L.requests : L.pymk}</h2><a href="${href}">See all</a></div><div>${cards}</div></div>`);
    records.set(el, { el, kind: `friends:${kind}`, kinds: new Set([kind]), surface: 'friends', born: frame });
    return el;
  }

  const builders = {
    home(root) {
      root.innerHTML = `<div><div role="region" aria-label="${L.stories}" style="height:90px"><a href="/stories/1/">one</a></div>
        <div><h3>${L.feed}</h3><div aria-hidden="true"></div><div data-list></div></div></div>`;
      const stories = root.querySelector('[role="region"]');
      records.set(stories, { el: stories, kind: 'stories', kinds: new Set(['stories']), surface: 'home', born: frame });
      const list = root.querySelector('[data-list]');
      fill('home', list, null, 6 + int(6));
      return { list, tail: null, count: 10 };
    },
    groups(root) {
      root.innerHTML = '<div role="feed"><div><span>Recent activity</span></div><div data-tail><div></div></div></div>';
      const list = root.firstElementChild;
      const tail = list.querySelector('[data-tail]');
      tail.removeAttribute('data-tail');
      fill('groups', list, tail, 6 + int(5));
      return { list, tail, count: 8 };
    },
    groupPage(root) {
      root.innerHTML = '<h1>A joined club</h1><div role="feed"></div>';
      fill('groupPage', root.lastElementChild, null, 6);
      return { list: root.lastElementChild, tail: null, count: 6 };
    },
    profile(root) {
      root.innerHTML = '<h1>Someone</h1><div role="feed"></div>';
      fill('profile', root.lastElementChild, null, 6);
      return { list: root.lastElementChild, tail: null, count: 6 };
    },
    search(root) {
      root.innerHTML = '<div role="feed"></div>';
      fill('search', root.firstElementChild, null, 8);
      return { list: root.firstElementChild, tail: null, count: 8 };
    },
    friends(root) {
      root.innerHTML = '<div><div data-column><div data-birthdays><span>Birthdays</span></div></div></div>';
      const column = root.querySelector('[data-column]');
      const birthdays = column.firstElementChild;
      column.insertBefore(friendsSection('requests'), birthdays);
      column.insertBefore(friendsSection('pymk'), birthdays);
      guard(birthdays, 'friends birthdays', 'friends');
      return { count: 0 };
    },
    friendRequests(root) {
      root.innerHTML = '<div><div data-column></div></div>';
      const el = friendsSection('requests');
      // The page the user asked for by address: it must not be blanked.
      records.delete(el);
      root.querySelector('[data-column]').append(el);
      guard(el, 'requests page opened directly', 'friendRequests');
      return { count: 0 };
    },
    marketplace(root) {
      root.innerHTML = '<div style="display:flex;flex-wrap:wrap"></div>';
      for (let i = 0; i < 16; i++) {
        const ad = chance(0.2);
        const card = make(`<div style="width:180px"><div><a href="/marketplace/item/${int(1e9)}/"><img alt="" width="160" height="160"><span>${pick(sentences)}</span>${ad ? `<span>${L.sponsored}</span>` : ''}</a></div></div>`);
        records.set(card, { el: card, kind: ad ? 'marketAd' : 'listing', kinds: new Set(ad ? ['ad'] : []), surface: 'marketplace', born: frame });
        root.firstElementChild.append(card);
      }
      return { count: 0 };
    },
    reels(root) {
      root.innerHTML = `<div data-scroller style="height:${'calc(100vh - 60px)'};overflow-y:scroll;scroll-snap-type:y mandatory"></div>
        <div style="position:fixed;right:8px;top:40%"><div><div role="button" tabindex="0" aria-label="Previous Card">up</div><div role="button" tabindex="0" aria-label="Next Card">down</div></div></div>`;
      const scroller = root.firstElementChild;
      const [prev, next] = root.querySelectorAll('[role="button"]');
      guard(prev, 'previous card button', 'reels');
      guard(next, 'next card button', 'reels');
      const reels = { scroller, count: 0, cards: [] };
      for (let i = 0; i < 7; i++) addReel(reels, i === 0 && config.firstReelAd);
      // Facebook's buttons go by position in the list, hidden or not.
      const go = (step) => {
        const cards = reels.cards.map((r) => r.el);
        const top = scroller.getBoundingClientRect().top;
        const at = cards.findIndex((c) => c.getBoundingClientRect().bottom > top + 2);
        cards[at + step]?.scrollIntoView({ behavior: 'smooth' });
      };
      prev.addEventListener('click', () => go(-1));
      next.addEventListener('click', () => go(1));
      reels.go = go;
      scroller.addEventListener('scroll', () => {
        touch();
        mountReels(reels);
      });
      return reels;
    },
  };

  function addReel(reels, forceAd) {
    const ad = forceAd || chance(0.22);
    const el = make('<div style="height:100%;scroll-snap-align:start;position:relative;background:#333;color:#fff"><img alt=""></div>');
    reels.scroller.append(el);
    const r = { el, kind: ad ? 'reelAd' : 'reel', kinds: new Set(ad ? ['ad'] : []), surface: 'reels', born: frame, name: personName() };
    records.set(el, r);
    reels.cards.push(r);
  }

  const near = (scroller, card) => (card.getBoundingClientRect().top - scroller.getBoundingClientRect().top) / scroller.clientHeight;
  const cover = (scroller, card) => {
    const view = scroller.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    return Math.max(0, Math.min(box.bottom, view.bottom) - Math.max(box.top, view.top)) / view.height;
  };

  function mountReels(reels) {
    const { scroller } = reels;
    if (!scroller.clientHeight) return;
    for (const r of reels.cards) {
      const card = r.el;
      if (!card.getClientRects().length) continue;
      const at = near(scroller, card);
      const video = card.querySelector('video');
      if (Math.abs(at) <= 1.8) {
        if (!video) card.insertAdjacentHTML('beforeend', '<video loop style="position:absolute;width:100%;height:100%"></video>');
      } else card.querySelectorAll('video, .info').forEach((el) => el.remove());
      const info = card.querySelector('.info');
      const entering = at <= 0.9 && cover(scroller, card) > 0;
      if (entering && !info && card.querySelector('video')) {
        r.coverAtLabel = cover(scroller, card);
        card.insertAdjacentHTML('beforeend', `<div class="info" style="position:absolute;bottom:20px"><div><a href="/profile.php?id=${int(1e6)}">${r.name}</a></div><div><span>${r.kinds.has('ad') ? L.ad : L.follow}</span></div><div dir="auto"><span>${chance(0.1) ? L.ad : pick(sentences)}</span></div></div>`);
      } else if (info && cover(scroller, card) === 0) info.remove();
    }
    const last = reels.cards.at(-1).el;
    if (near(scroller, last) < 3 && reels.cards.length < 40 && !reels.loading) {
      reels.loading = true;
      setTimeout(() => {
        for (let i = 0; i < 3; i++) addReel(reels, false);
        reels.loading = false;
      }, 50 + int(200));
    }
  }

  const PATHS = { home: '/', groups: '/groups/feed/', groupPage: '/groups/55/', profile: '/some.profile', search: '/search/top/?q=x', friends: '/friends', friendRequests: '/friends/requests/', marketplace: '/marketplace/', reels: '/reel/1001/' };
  const surfaceOf = (path) => {
    if (path.startsWith('/groups/feed')) return 'groups';
    if (path.startsWith('/groups/')) return 'groupPage';
    if (path.startsWith('/search')) return 'search';
    if (path.startsWith('/friends/requests')) return 'friendRequests';
    if (path.startsWith('/friends')) return 'friends';
    if (path.startsWith('/marketplace')) return 'marketplace';
    if (path.startsWith('/reel/')) return 'reels';
    if (path === '/' || path === '/home.php') return 'home';
    return 'profile';
  };

  function show(name) {
    if (current === name) return;
    touch();
    const old = surfaces[current];
    if (old) {
      old.scroll = scrollY;
      if (KEPT.has(current) || (current === 'home' && config.keepHome)) {
        old.root.style.display = 'none';
        if (config.ariaHidden) old.root.setAttribute('aria-hidden', 'true');
      } else {
        old.root.remove();
        for (const [el] of records) if (old.root.contains(el)) records.delete(el);
        delete surfaces[current];
      }
    }
    // Unless the run says otherwise, no earlier page is left under the reels viewer.
    if (name === 'reels' && !config.keepHome) {
      for (const [kept, gone] of Object.entries(surfaces)) {
        if (kept === 'reels') continue;
        gone.root.remove();
        for (const [el] of records) if (gone.root.contains(el)) records.delete(el);
        delete surfaces[kept];
      }
    }
    current = name;
    let s = surfaces[name];
    if (s) {
      s.root.style.display = '';
      s.root.removeAttribute('aria-hidden');
      scrollTo(0, s.scroll ?? 0);
    } else {
      const root = make('<div role="main" style="min-width:600px"></div>');
      s = surfaces[name] = { root, ...builders[name](root) };
      // Posts are built detached; judge truth visibility from the moment they are attached.
      stage().append(root);
      scrollTo(0, 0);
      if (name === 'reels') mountReels(s);
    }
    s.shown = frame;
  }

  // ---------- navigation and overlays ----------
  let overlay = null;
  function closeOverlay() {
    overlay?.el.remove();
    overlay = null;
  }
  function route() {
    const path = location.pathname;
    const state = history.state;
    if (state?.overlay) return openOverlayDom(state.overlay, state.over);
    closeOverlay();
    show(surfaceOf(path));
  }
  // React may paint and move the address together in either order, or some frames apart.
  let pending = false;
  function navigate(path, historyState, render) {
    const order = config.order ?? (config.domFirst ? 'dom' : 'url');
    const push = () => history.pushState(historyState, '', path);
    const later = (run, wait = 30 + int(150)) => {
      pending = true;
      setTimeout(() => {
        run();
        pending = false;
      }, wait);
    };
    if (order === 'dom') {
      render();
      push();
    } else if (order === 'url') {
      push();
      render();
    } else if (order === 'urlFirst') {
      push();
      // As measured live: the page is drawn well after its address.
      later(render, 270 + int(931));
    } else {
      render();
      later(push);
    }
  }
  const goto = (name, path = PATHS[name]) => navigate(path, {}, () => {
    closeOverlay();
    show(name);
  });
  addEventListener('popstate', route);

  function openOverlayDom(type, over) {
    closeOverlay();
    if (over && over !== current) show(over);
    const el = make('<div role="dialog" aria-label="Viewer" style="position:fixed;inset:0;z-index:50;background:#111;color:#fff;overflow:auto"></div>');
    const person = personName();
    if (type === 'photo') {
      el.innerHTML = `<div style="height:300px;width:400px;background:#444"><img alt=""></div><div>
        <div data-ad-rendering-role="profile_name"><h2><a href="/x.y">${person}</a></h2></div>
        <div data-ad-rendering-role="story_message">${pick(sentences)}</div>${actions()}</div>`;
    } else if (type === 'post') {
      const record = buildPost('home', 'friend');
      sprite().insertAdjacentHTML('beforeend', record.spriteParts.join(''));
      el.style.background = 'rgba(0,0,0,.6)';
      el.innerHTML = '<div style="margin:40px auto;width:600px;background:#fff;color:#000"></div>';
      el.firstElementChild.append(record.el);
      guard(record.el, 'post opened in a dialog', over);
    } else {
      el.innerHTML = `<div style="height:400px;background:#222"><a href="/stories/2/">${person}</a><div role="button">Next story</div></div>`;
    }
    document.getElementById('overlays').append(el);
    overlay = { type, el, opaque: type !== 'post' };
  }

  function openOverlay(type) {
    if (overlay || current === 'reels') return false;
    const paths = {
      photo: `/photo/?fbid=${int(1e9)}`,
      post: current === 'groups' || current === 'groupPage' ? `/groups/${100 + int(900)}/posts/${int(1e9)}/` : `/some.one/posts/pfbid${int(1e9)}`,
      story: `/stories/${int(1e9)}/`,
    };
    const over = current;
    navigate(paths[type], { overlay: type, over }, () => openOverlayDom(type, over));
    return true;
  }

  // ---------- actions ----------
  const mounted = () => [...records.values()].filter((r) => r.surface === current && r.el.isConnected && !r.isModule && !['friends', 'reels', 'marketplace'].includes(r.surface) && r.kind !== 'stories');
  const userScroll = (y) => {
    touch();
    scrollBy(0, y);
  };
  const acts = {
    scroll: (x) => (current === 'reels' ? surfaces.reels.scroller.scrollBy({ top: (x - 0.3) * 1500, behavior: 'smooth' }) : userScroll(Math.round((x - 0.3) * 1600))),
    jump: (x) => userScroll((x < 0.5 ? -1 : 1) * 5000),
    bottom: () => {
      touch();
      scrollTo(0, document.documentElement.scrollHeight);
    },
    load: () => loadMore(current),
    home: () => {
      if (current !== 'home' || overlay) return goto('home');
      // Clicking Home on the home feed: scroll up and put fresh posts in the same list.
      touch();
      scrollTo(0, 0);
      const s = surfaces.home;
      setTimeout(() => {
        touch();
        const old = [...s.list.children];
        old.slice(0, 3 + int(old.length)).forEach((el) => {
          records.delete(el);
          el.remove();
        });
        fill('home', s.list, s.list.firstChild, 4 + int(5));
      }, 30 + int(200));
    },
    photo: () => openOverlay('photo'),
    post: () => openOverlay('post'),
    story: () => openOverlay('story'),
    close: () => overlay && history.back(),
    back: () => history.state && history.back(),
    forward: () => history.forward(),
    groups: () => goto('groups'),
    friends: () => goto('friends'),
    friendRequests: () => goto('friendRequests'),
    marketplace: () => goto('marketplace'),
    search: () => goto('search'),
    groupPage: () => goto('groupPage'),
    profile: () => goto('profile'),
    reels: () => goto('reels', `/reel/${int(1e9)}/`),
    requery: () => {
      // Another group, profile or search: React keeps the list and draws other posts in it.
      if (overlay || !['groupPage', 'profile', 'search'].includes(current)) return;
      const s = surfaces[current];
      const surface = current;
      const path = { groupPage: `/groups/${100 + int(900)}/`, profile: `/other.${int(1e6)}`, search: `/search/top/?q=${int(1e6)}` }[surface];
      navigate(path, {}, () => {
        touch();
        for (const el of [...s.list.children]) records.delete(el);
        s.list.replaceChildren();
        fill(surface, s.list, null, 5);
      });
    },
    reelNext: (x) => {
      const s = surfaces.reels;
      if (current !== 'reels' || overlay) return;
      if (x < 0.6) s.go(x < 0.45 ? 1 : -1);
      else s.scroller.scrollBy({ top: (x < 0.9 ? 1 : -1) * s.scroller.clientHeight, behavior: x < 0.75 ? 'smooth' : 'instant' });
      // The address follows the card, until the viewer is being left.
      setTimeout(() => current === 'reels' && !pending && history.replaceState(history.state, '', `/reel/${int(1e9)}/`), 300);
    },
    reuse: (x) => {
      // React keeps a node and draws another post in it.
      const list = mounted().filter((r) => r.el.parentElement === surfaces[current]?.list);
      if (!list.length) return;
      const target = list[Math.floor(x * list.length)];
      const next = buildPost(current === 'groupPage' ? 'groupPage' : current);
      sprite().insertAdjacentHTML('beforeend', next.spriteParts.join(''));
      touch();
      target.el.replaceChildren(...next.el.childNodes);
      records.set(target.el, { ...next, el: target.el, born: frame });
      deliverLate(records.get(target.el));
    },
    virtualise: () => {
      // Far posts lose their content and keep their height; they are drawn again when near.
      for (const r of mounted()) {
        const box = r.el.getBoundingClientRect();
        if (r.parked || !box.height || (box.bottom > -1500 && box.top < innerHeight + 1500)) continue;
        r.parked = [...r.el.childNodes];
        r.el.style.minHeight = `${box.height}px`;
        r.el.replaceChildren();
      }
    },
    header: (x) => {
      const list = mounted().filter((r) => !r.parked);
      const r = list[Math.floor(x * list.length)];
      const head = r?.el.querySelector('.header');
      if (!head) return;
      touch();
      head.replaceWith(head.cloneNode(true));
    },
    expand: (x) => {
      const list = mounted().filter((r) => !r.parked && r.el.checkVisibility());
      const r = list[Math.floor(x * list.length)];
      const ul = r?.el.querySelector('ul');
      if (!ul) return;
      touch();
      ul.insertAdjacentHTML('beforeend', `<li><div role="article"><a href="/c">${personName()}</a><div dir="auto">${pick(sentences)}</div><div role="button">${L.follow}</div></div></li>`);
    },
    like: (x) => {
      const list = mounted().filter((r) => !r.parked && r.el.checkVisibility());
      const button = list[Math.floor(x * list.length)]?.el.querySelector('[data-ad-rendering-role="like_button"]');
      if (button) button.textContent = button.textContent === 'Like' ? 'Liked' : 'Like';
    },
    sprite: () => {
      // Definitions nobody points at any more are dropped, and a few are drawn again.
      const used = new Set([...document.querySelectorAll('#surfaces use')].map((u) => u.getAttribute('xlink:href').slice(1)));
      for (const span of [...sprite().children]) {
        const id = span.getAttribute('data-chain');
        const parkedUse = [...records.values()].some((r) => r.parked?.some((n) => n.querySelector?.(`use[*|href="#${CSS.escape(id)}"]`)));
        if (!used.has(id) && !parkedUse && !id.startsWith(':d')) span.remove();
        else if (chance(0.1)) span.replaceWith(span.cloneNode(true));
      }
    },
    menu: () => {
      document.getElementById('menu')?.remove();
      const menu = make(`<div id="menu" role="menu" style="position:fixed;right:10px;top:50px;width:200px;background:#fff;border:1px solid"><a href="/x">${personName()}</a><div role="menuitem">${L.follow}</div></div>`);
      document.getElementById('overlays').append(menu);
      guard(menu, 'menu', null);
      setTimeout(() => menu.remove(), 300);
    },
    // Facebook drawing again in a feed it keeps but is not showing.
    hiddenHeaders: () => {
      for (const [name, s] of Object.entries(surfaces)) {
        if (name !== current) s.root.querySelectorAll('[data-ad-rendering-role="profile_name"]').forEach((n) => n.replaceWith(n.cloneNode(true)));
      }
    },
    wait: () => {},
  };

  // The unit under `like`, for a real click by the driver.
  function likeTarget() {
    for (const r of mounted()) {
      const button = r.el.querySelector('[data-ad-rendering-role="like_button"]');
      const box = button?.getBoundingClientRect();
      if (!covered(r) && box && box.height && box.top > 60 && box.bottom < innerHeight && !overlay) {
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return { x: box.left + box.width / 2, y: box.top + box.height / 2, reachable: hit === button || button.contains(hit) };
      }
    }
    return null;
  }

  // Loading more as the reader nears the end, like the real feed.
  let autoLoads = 0;
  function feedEnd() {
    const s = surfaces[current];
    if (!s?.list || overlay || !s.root.checkVisibility()) return;
    if (scrollY + innerHeight * 2 > document.documentElement.scrollHeight && !s.loading && autoLoads < 40) {
      autoLoads += 1;
      loadMore(current);
    }
  }

  // ---------- the checker ----------
  function report(rule, r, extra = {}) {
    const surface = r.surface ?? current;
    const context = overlay ? `under ${overlay.type}` : (log.at(-1)?.type ?? 'load');
    const key = `${rule}|${surface}|${r.kind}`;
    let v = violations.get(key);
    if (!v) {
      violations.set(key, (v = { key, rule, surface, kind: r.kind, context, path: location.pathname + location.search, action: log.length, frames: 0, steps: log.slice(-12).map((a) => a.type), marks: [`f${frame}`, ...marks], overlay: overlay?.type, bornPath: r.bornPath, bornOn: r.bornOn, mark: r.el?.closest?.('[data-clarity]')?.getAttribute('data-clarity') ?? null, ...extra }));
    }
    if (extra.part > v.part) v.part = extra.part;
    v.frames += 1;
  }

  const shown = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().height > 0;

  let anchor = null;
  function check() {
    frame += 1;
    const now = performance.now();
    if (!current) return;
    const s = surfaces[current];
    const grace = now < graceUntil;
    const main = s.root;
    const mainShown = main.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    if (now - started > 450 && !mainShown) {
      let by = main;
      while (by && getComputedStyle(by).display !== 'none' && getComputedStyle(by).opacity !== '0') by = by.parentElement;
      report('R4-blank', { surface: current, kind: 'main' }, { by: by ? by.outerHTML.slice(0, 160) : main.isConnected ? 'visibility' : 'detached' });
    }
    if (!mainShown) return;
    
    for (const [el, r] of records) {
      if (!el.isConnected || r.parked) continue;
      if (r.surface !== current && r.surface !== 'nav' && r.surface !== 'column') continue;
      if (r.surface === 'reels') {
        checkReel(s, r, grace);
        continue;
      }
      // An ancestor the extension hid counts; a surface Facebook itself hid does not.
      const box = shown(el);
      const hide = covered(r);
      if (grace) {
        r.wasHidden = false;
        continue;
      }
      if (!box) {
        if (hide) r.wasHidden = true;
        else report(settings.cleanMode ? 'R2-hidden' : 'R6-still-hidden', r, { mark: el.closest('[data-clarity]')?.getAttribute('data-clarity') ?? null, html: el.outerHTML.slice(0, 200) });
        continue;
      }
      if (!hide) continue;
      const rect = el.getBoundingClientRect();
      const inView = rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
      if (r.wasHidden) {
        report('R3-came-back', r, { inView });
        continue;
      }
      // A label that arrived late may leave what is being read until it scrolls away.
      if (r.late === true) continue;
      if (r.late === 'arrived') {
        if (r.reading && inView) continue;
        r.reading = false;
        if (frame - (r.left ??= Math.max(r.arrived, frame)) < 6) continue;
      }
      if (inView && !(overlay && overlay.opaque)) report(r.late ? 'R1-visible-late' : 'R1-visible', r, { age: frame - r.born });
    }

    for (const g of guarded) {
      if (!g.el.isConnected || (g.surface && g.surface !== current)) continue;
      if (!grace && !shown(g.el)) report('R2-protected-hidden', { surface: current, kind: g.label });
    }
    if (overlay && !shown(overlay.el)) report('R2-protected-hidden', { surface: current, kind: `${overlay.type} viewer` });

    // R5: nothing the reader is looking at moves unless the user or the page moved it.
    if (current !== 'reels' && !overlay) {
      if (anchor && anchor.dirty === dirty && anchor.surface === current && anchor.el.isConnected && !grace) {
        const top = anchor.el.getBoundingClientRect().top;
        if (Math.abs(top - anchor.top) > 2 && shown(anchor.el)) report('R5-jump', { surface: current, kind: 'post' }, { by: Math.round(top - anchor.top), scrollY: Math.round(scrollY) });
      }
      anchor = null;
      for (const r of records.values()) {
        if (r.surface !== current || r.parked || !r.el.isConnected || covered(r)) continue;
        const top = r.el.getBoundingClientRect().top;
        if (top >= 0 && top < innerHeight / 2 && shown(r.el)) {
          anchor = { el: r.el, top, dirty, surface: current };
          break;
        }
      }
    } else anchor = null;
  }

  function checkReel(s, r, grace) {
    const { el } = r;
    const hide = covered(r);
    const visible = el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    if (grace) {
      r.wasHidden = false;
      return;
    }
    if (!visible) {
      if (hide) r.wasHidden = true;
      // A blank card with nothing after it is only allowed for an ad.
      else report(settings.cleanMode ? 'R2-hidden' : 'R6-still-hidden', r, { mark: el.getAttribute('data-clarity') });
      return;
    }
    if (blocked()) {
      const video = el.querySelector('video');
      if (video && (!video.muted || !video.paused)) report('R-blocked-video-live', { surface: 'reels', kind: 'video' });
      return;
    }
    if (!hide) return;
    const part = cover(s.scroller, el);
    if (r.wasHidden && part > 0) report('R3-came-back', r, { part });
    else if (el.querySelector('.info') && part > 0.155) {
      // Labelled while already filling the screen: the engine may leave it.
      const rule = r.coverAtLabel <= 0.155 ? 'R1-reel-ad' : el === s.cards[0].el ? 'info-reel-first-card-ad' : 'info-reel-ad-labelled-late';
      report(rule, r, { part: +part.toFixed(2), coverAtLabel: +(r.coverAtLabel ?? 0).toFixed(2) });
    }
  }
  const blocked = () => Boolean(document.querySelector('[data-clarity-notice]'));

  // The extension's marks as they come and go, for explaining a failure.
  const marks = [];
  new MutationObserver((list) => {
    for (const m of list) {
      marks.push(`f${frame} ${m.target.hasAttribute('data-clarity') ? '+' : '-'}${records.get(m.target)?.kind ?? m.target.tagName}@${Math.round(m.target.getBoundingClientRect().top)}`);
      if (marks.length > 12) marks.shift();
    }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-clarity'] });

  // ---------- boot ----------
  let longTasks = 0;
  new PerformanceObserver((list) => {
    for (const task of list.getEntries()) if (task.duration > 200) longTasks += 1;
  }).observe({ type: 'longtask' });

  history.scrollRestoration = 'manual';
  document.body.innerHTML = `
    <div role="banner" style="height:44px;position:sticky;top:0;background:#fff;z-index:10"><div role="navigation"><ul style="display:flex;gap:12px;margin:0;list-style:none">
      <li><a href="/">Home</a></li><li data-nav="reelsLink"><span><a href="/reel/">R</a></span></li><li><a href="/marketplace/">M</a></li><li><a href="/groups/feed/">G</a></li></ul></div></div>
    <div style="display:flex;align-items:flex-start">
      <div role="navigation" style="width:160px;position:sticky;top:44px"><ul>
        <li data-nav="requestsLink"><a href="/friends/requests/">Requests</a></li><li data-nav="suggestLink"><a href="/friends/suggestions/">Suggestions</a></li>
        <li data-keep><a href="/friends/list/">All friends</a></li><li data-nav="metaLink"><a href="https://l.facebook.com/l.php?u=https%3A%2F%2Fmeta.ai%2F&h=x">Assistant</a></li></ul></div>
      <div id="surfaces" style="width:620px"></div>
      <div role="complementary" style="width:260px;position:sticky;top:44px"><div>
        <div data-ads><h3>${L.sponsored}</h3><a href="https://shop.example/"><img alt="" width="200" height="80">Shop</a></div>
        <div data-contacts><h3>Contacts</h3><a href="/messages/t/1">${personName()}</a></div></div></div>
    </div>
    <div id="overlays"></div>
    <div id="sprite" style="height:0;overflow:hidden"></div>`;
  for (const li of document.querySelectorAll('[data-nav]')) {
    records.set(li, { el: li, kind: li.dataset.nav, kinds: new Set([li.dataset.nav]), surface: 'nav', born: 0 });
    li.removeAttribute('data-nav');
  }
  const ads = document.querySelector('[data-ads]');
  records.set(ads, { el: ads, kind: 'columnAd', kinds: new Set(['ad']), surface: 'column', born: 0 });
  guard(document.querySelector('[data-contacts]'), 'contacts', null);
  guard(document.querySelector('[data-keep]'), 'friends list link', null);
  document.querySelectorAll('[data-ads], [data-contacts], [data-keep]').forEach((el) => [...el.attributes].forEach((a) => a.name.startsWith('data-') && el.removeAttribute(a.name)));
  // The label chains of dialogs and the like are never collected.
  show(surfaceOf(location.pathname));

  addEventListener('scroll', touch, true);
  addEventListener('resize', touch);

  // Sampled after layout, just before each frame is painted.
  const probe = document.createElement('i');
  probe.style.cssText = 'position:fixed;bottom:0;left:0;height:1px;display:block';
  let width = 1;
  new ResizeObserver(check).observe(probe);
  const tick = () => {
    if (!probe.isConnected) document.documentElement.append(probe);
    width = 3 - width;
    probe.style.width = `${width}px`;
    feedEnd();
    if (current === 'reels') mountReels(surfaces.reels);
    for (const r of records.values()) {
      if (!r.parked || !r.el.isConnected) continue;
      const box = r.el.getBoundingClientRect();
      if (box.height && box.bottom > -800 && box.top < innerHeight + 800) {
        r.el.replaceChildren(...r.parked);
        r.el.style.minHeight = '';
        r.parked = null;
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  window.mock = {
    input(type) {
      log.push({ type });
    },
    act(type, x) {
      // Between address and drawing the old page is still there to be scrolled and redrawn.
      if (pending && !['scroll', 'jump', 'bottom', 'load', 'wait', 'virtualise', 'header', 'expand', 'like', 'sprite', 'menu'].includes(type)) return;
      log.push({ type, x });
      autoLoads = Math.max(0, autoLoads - 1);
      acts[type](x);
    },
    likeTarget,
    changing(ms) {
      graceUntil = performance.now() + ms;
    },
    settings(next) {
      settings = next;
      for (const r of records.values()) r.wasHidden = false;
    },
    state: () => ({ current, overlay: overlay?.type ?? null, path: location.pathname }),
    result: () => ({ violations: [...violations.values()], frames: frame, posts: records.size, longTasks }),
    note: report,
  };
})();
