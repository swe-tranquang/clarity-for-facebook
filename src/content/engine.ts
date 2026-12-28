import type { ExtensionSettings, HiddenCounts, HiddenReason, TabStats } from '@/types';
import {
  classify,
  findAuthor,
  findFriendSections,
  findReels,
  findRightColumnAd,
  hasSponsoredLabel,
  isReelAd,
  reelAuthors,
  type Context,
} from './detect';
import { LinkCleaner } from './links';
import { isDisplayed, Pages } from './pages';
import { ReelsPage } from './reels';
import { createMutedMatcher, LABELS, lacksWord, normalize } from './text';

const MARK = 'data-clarity';
// Hidden but still taking its place.
const BLANK = 'blank';
const UNIT = '[aria-posinset]';
const REVEALING = new Set(['aria-hidden', 'class', 'hidden', 'style']);
const LIKE = '[data-ad-rendering-role="like_button"]';
// Signs of a post: seeing one outside the known feed means the feed may be elsewhere.
const POST = `${UNIT}, ${LIKE}, [data-ad-rendering-role="profile_name"]`;
const ATTRIBUTES = new Set([
  'aria-haspopup',
  'aria-hidden',
  'aria-label',
  'aria-labelledby',
  'aria-posinset',
  'data-ad-comet-preview',
  'data-ad-preview',
  'data-ad-rendering-role',
  'data-pagelet',
  'href',
  'id',
  'role',
]);
const STORIES = '[data-pagelet="Stories"], [role="region"][aria-label]';
const COLUMN = '[role="complementary"]';
const MAIN = '[role="main"]';
const BUTTON = '[role="button"], button';
// Anything a reader could be looking at; loading placeholders have none of it.
const CONTENT = '[data-ad-rendering-role], a[href], img, video';
// More new units than this at once and measuring them costs more than their order is worth.
const SORT_LIMIT = 200;
// Work done before the next paint; what does not fit waits for that frame's animation callback.
const FRAME_BUDGET_MS = 10;

// Blocks that stand in a post's place and have no author.
const MODULES = new Set<HiddenReason>(['removeReels', 'removePeopleYouMayKnow', 'removeGroupSuggestions']);

interface Post {
  author?: string;
  /** When it was first judged and left visible. */
  frame?: number;
  hidden?: boolean;
  counted?: boolean;
}

const isFriends = (path: string) => /^\/friends\/?$/.test(path);
const isReels = (path: string) => path.startsWith('/reel/');
const isSearch = (path: string) => path.startsWith('/search');
const unitSelector = (path: string) => (isSearch(path) ? `${UNIT}, [role="article"]` : UNIT);

/** A feed child holding two posts means the wrong container was picked: never hide it. */
function holdsOnePost(el: Element): boolean {
  return (
    el.querySelectorAll(LIKE).length <= 1 && outermost(el.querySelectorAll(UNIT), UNIT).length <= 1
  );
}

const hasPost = (el: Element) => el.matches(POST) || el.querySelector(POST) !== null;

function outermost(elements: Iterable<Element>, selector: string): Element[] {
  return Array.from(elements).filter((el) => !el.parentElement?.closest(selector));
}

export class Engine {
  private context: Context | null = null;
  private roots = new Set<Element>();
  private removed = new Set<Element>();
  // New or changed units are judged before paint; re-checks of judged ones wait until after a frame,
  // when reading styles forces nothing.
  private items = new Set<Element>();
  private backlog = new Set<Element>();
  private sortBacklog = false;
  private cards = new WeakSet<Element>();
  // Kept here, not in the page, so Facebook cannot read why something was hidden.
  private reasons = new WeakMap<Element, HiddenReason>();
  // Ids are reused and nodes recycled, so remember what each id meant and who asked.
  private references = new Map<string, { target: Element | null; items: Set<Element> }>();
  private referencesOf = new Map<Element, Set<string>>();
  private referenced = new WeakMap<Element, string>();
  private pruning = this.referencesOf.keys();
  // Feeds stay in the page under dialogs and other routes, so there can be several.
  private feeds = new WeakSet<Element>();
  private lists: Element[] = [];
  // Verdicts follow the page a container shows, not the address bar.
  private pages: Pages;
  private feedStale = true;
  private headingParent: Element | null = null;
  private reels: Element | null = null;
  // A reel's label is only mounted while it is on screen, so the verdict has to be remembered.
  private adReels = new WeakMap<Element, string[]>();
  // Marked sections are judged together with the container that holds them.
  private owners = new WeakMap<Element, Element>();
  // What is known about the post an element currently holds: counting and reading history go with it.
  private posts = new WeakMap<Element, Post>();
  // What was on screen under a label that proved wrong does not count as read.
  private readSince = 0;
  private corrections = 0;
  // Reasons the user just switched on: those apply at once, even to what is being read.
  private asked = new Set<HiddenReason>();
  private settings: ExtensionSettings | null = null;
  private reading: IntersectionObserver | null = null;
  private frame = 0;
  private frameQueued = false;
  private backlogQueued = false;
  private spent = 0;
  private spentSince = 0;
  private idleQueued = false;
  private path = '';
  private settled: (() => void) | null = null;
  private reelsPage: ReelsPage;
  private links: LinkCleaner;
  // Hidden units not yet saved to the all-time total.
  private unsaved = 0;
  private observer = new MutationObserver((records) => this.onMutations(records));

  constructor(
    private readonly doc: Document = document,
    message: (key: string) => string = () => ''
  ) {
    this.reelsPage = new ReelsPage(doc, message);
    this.links = new LinkCleaner(doc);
    this.pages = new Pages(doc, () => {
      if (!this.context) return;
      this.reset();
      this.run();
    });
    // Here, at document_start, to be ahead of the page's own listeners.
    this.links.listen(true);
  }

  /** `onSettled` runs once everything present at the start has been judged. */
  start(settings: ExtensionSettings, onSettled?: () => void): void {
    // No attributeFilter: it would drop the namespaced xlink:href.
    this.observer.observe(this.doc, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeOldValue: true,
    });
    this.doc.addEventListener('click', this.onClick, true);
    this.doc.addEventListener('keydown', this.onKey, true);
    this.links.listen(true);
    this.settled = onSettled ?? null;
    this.apply(settings);
  }

  stop(): void {
    this.observer.disconnect();
    this.doc.removeEventListener('click', this.onClick, true);
    this.doc.removeEventListener('keydown', this.onKey, true);
    this.reading?.disconnect();
    this.reelsPage.update(false);
    this.links.use(false);
    this.links.listen(false);
    this.context = null;
  }

  apply(settings: ExtensionSettings): void {
    const root = this.doc.documentElement;
    const on = settings.cleanMode;
    root.toggleAttribute('data-clarity-enabled', on);
    root.toggleAttribute('data-clarity-reveal', on && settings.revealHidden);
    // Navigation links need no judging: content.css hides them from these words.
    const links = [
      settings.removeReels && 'reels',
      settings.removeFriendRequests && 'requests',
      settings.removePeopleYouMayKnow && 'suggestions',
      settings.hideMetaAI && 'metaai',
    ].filter(Boolean);
    if (on && links.length) root.setAttribute('data-clarity-hide', links.join(' '));
    else root.removeAttribute('data-clarity-hide');

    this.links.use(on && settings.cleanLinks);
    this.noteRequests(settings);
    this.notePage(this.doc.location.pathname);
    this.feedStale = true;
    this.reelsPage.update(on && settings.blockReelsPage);
    if (!on) {
      this.context = null;
      this.roots.clear();
      this.removed.clear();
      this.items.clear();
      this.backlog.clear();
      this.reading?.disconnect();
      this.reading = null;
      this.references.clear();
      this.referencesOf.clear();
      this.doc.querySelectorAll(`[${MARK}]`).forEach((el) => this.mark(el, null));
      this.finish();
      return;
    }
    this.context = { settings, muted: createMutedMatcher(settings.mutedWords), path: '', lang: '' };
    this.sortBacklog = true;
    this.reset();
    this.run();
  }

  private noteRequests(settings: ExtensionSettings): void {
    const before = this.settings;
    this.settings = settings;
    if (!before) return;
    for (const [key, value] of Object.entries(settings)) {
      if (value === true && (!before.cleanMode || before[key as keyof ExtensionSettings] === false)) {
        this.asked.add(key as HiddenReason);
      }
    }
    if (!before.cleanMode || settings.mutedWords.some((word) => !before.mutedWords.includes(word))) {
      this.asked.add('mutedWord');
    }
  }

  /** Hands over the units hidden since the last call, for the all-time total. */
  takeHidden(): number {
    const hidden = this.unsaved;
    this.unsaved = 0;
    return hidden;
  }

  get unsavedHidden(): number {
    return this.unsaved;
  }

  stats(): Omit<TabStats, 'allTime' | 'since'> {
    const counts: HiddenCounts = {};
    let total = 0;
    this.doc.querySelectorAll(`[${MARK}]`).forEach((el) => {
      const reason = this.reasons.get(el);
      if (!reason) return;
      counts[reason] = (counts[reason] ?? 0) + 1;
      total += 1;
    });
    const feedFound = this.lists.some((list) => list.isConnected) || this.doc.querySelector(UNIT) !== null;
    const { lang } = this.doc.documentElement;
    return { counts, total, feedFound, languageSupported: !lacksWord(lang, 'follow') && !lacksWord(lang, 'join') };
  }

  // The Reels page has its own sidebar links, which stay.
  private notePage(path: string): void {
    this.doc.documentElement.toggleAttribute('data-clarity-reels-page', isReels(path));
  }

  private addMarked(el: Element): void {
    this.queue(this.owners.get(el) ?? el);
  }

  private queue(el: Element): void {
    if (this.items.has(el)) return;
    (this.posts.has(el) || el.hasAttribute(MARK) ? this.backlog : this.items).add(el);
  }

  // Runs before the browser paints what just changed.
  private onMutations(records: MutationRecord[]): void {
    this.reelsPage.check();
    if (!this.context) return;
    const visited = new Set<Node>();
    const path = this.doc.location.pathname;
    this.notePage(path);
    const units = unitSelector(this.pages.current());
    for (const record of records) {
      const attribute = record.attributeName;
      if (record.type === 'attributes' && REVEALING.has(attribute!) && this.pages.revealed(record.target as Element)) this.reset();
      if (record.type === 'attributes' && !ATTRIBUTES.has(attribute!)) continue;
      const target = record.target as Element;
      if (attribute === 'id') {
        this.checkId(record.oldValue);
        this.checkId(target.id);
      }
      record.addedNodes.forEach((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const el = node as Element;
        this.roots.add(el);
        // A kept node put back may hold another post by now.
        if (el.parentElement && this.feeds.has(el.parentElement)) this.items.add(el);
      });
      if (this.references.size) {
        record.removedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) this.removed.add(node as Element);
        });
      }
      if (this.reels && record.target === this.reels && record.addedNodes.length) {
        // An ad left in place for want of a next reel can go now.
        this.reels.querySelectorAll(`:scope > [${MARK}="${BLANK}"]`).forEach((card) => this.items.add(card));
      }
      if (this.movesFeed(record)) this.feedStale = true;
      let node: Node | null = record.target;
      let unit: Element | null = null;
      while (node && !visited.has(node)) {
        visited.add(node);
        if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as Element;
          const parent = el.parentElement;
          if (el.matches(units)) unit = el;
          if (parent && (this.feeds.has(parent) || parent === this.reels)) this.items.add(el);
          if (el.hasAttribute(MARK)) this.items.add(this.owners.get(el) ?? el);
          if (this.cards.has(el)) this.items.add(el);
          if (el.matches(COLUMN) || (el.matches(MAIN) && isFriends(this.pages.known(el)))) this.items.add(el);
          if (record.type === 'attributes' && el === record.target && el.matches(STORIES)) this.items.add(el);
          const id = this.referenced.get(el);
          if (id !== undefined) this.references.get(id)?.items.forEach((item) => this.items.add(item));
        }
        node = node.parentNode;
      }
      if (unit && !this.inFeed(unit)) this.items.add(unit);
    }
    // A closing viewer leaves nothing to queue, yet the new address may name a page.
    if (this.pending() || path !== this.path) this.run();
  }

  /** Changes that can make a different container the feed; new posts are caught when scanned. */
  private movesFeed({ type, target, addedNodes, attributeName }: MutationRecord): boolean {
    const el = target.nodeType === Node.ELEMENT_NODE ? (target as Element) : target.parentElement;
    if (!el || this.inFeed(el)) return false;
    const candidate = this.headingParent && el.parentElement === this.headingParent;
    if (type === 'attributes') {
      if (attributeName === 'aria-hidden') return Boolean(candidate);
      if (attributeName === 'role') return el.matches('[role="feed"]');
      return (attributeName === 'data-ad-rendering-role' || attributeName === 'aria-posinset') && el.matches(POST);
    }
    const heading = el.closest('h2, h3');
    if (heading) return LABELS.feed.has(normalize(heading.textContent));
    // A list beside the feed heading, or beside the chosen feed, is filling up.
    return Boolean(
      addedNodes.length &&
        (candidate || el === this.headingParent || this.lists.some((list) => el.parentElement === list.parentElement))
    );
  }

  private pending(): boolean {
    return Boolean(this.roots.size || this.items.size || this.backlog.size || this.feedStale);
  }

  private run(afterFrame = false): void {
    const context = this.context;
    if (!context) return;
    this.queueFrame();
    const started = performance.now();
    // The frame callback resets the budget; the clock does too, for tabs that get no frames.
    if (started - this.spentSince > 50) [this.spent, this.spentSince] = [0, started];
    if (this.spent >= FRAME_BUDGET_MS) return;

    context.lang = this.doc.documentElement.lang;
    const path = this.doc.location.pathname;
    if (path !== context.path) {
      context.path = path;
      // The address changes with every reel; the viewer stays.
      if (this.path && this.path !== path && !(isReels(this.path) && isReels(path))) {
        this.feedStale = true;
        this.reset();
      }
      this.path = path;
    }
    const shown = this.pages.current();
    // A failed search is remembered until something relevant changes.
    if (this.feedStale || this.lists.some((list) => !list.isConnected)) this.updateFeed();

    const end = started + FRAME_BUDGET_MS - this.spent;
    let sorted = false;
    do {
      const root: Element | undefined = this.roots.values().next().value;
      if (root) {
        this.roots.delete(root);
        this.checkIds(root);
        this.scan(root, shown);
        continue;
      }
      if (!sorted) this.order(afterFrame);
      sorted = true;
      const queue = this.items.size || !afterFrame ? this.items : this.backlog;
      const item: Element | undefined = queue.values().next().value;
      if (!item) break;
      this.items.delete(item);
      this.backlog.delete(item);
      if (item.isConnected) this.evaluate(item, context);
    } while (performance.now() < end);
    this.spent += performance.now() - started;

    if (this.backlog.size) this.queueBacklog();
    if (this.removed.size || this.referencesOf.size) this.queueIdle();
    if (!this.pending()) this.finish();
  }

  // Measuring forces layout, so the backlog is only measured when the user is waiting to see a change.
  private order(afterFrame: boolean): void {
    if (this.items.size > 8 && this.items.size <= SORT_LIMIT) this.items = this.nearestFirst(this.items);
    if (afterFrame && this.sortBacklog && this.backlog.size) {
      this.sortBacklog = false;
      this.backlog = this.nearestFirst(this.backlog);
    }
  }

  private finish(): void {
    this.asked.clear();
    this.settled?.();
    this.settled = null;
  }

  private nearestFirst(items: Set<Element>): Set<Element> {
    const height = this.doc.defaultView!.innerHeight;
    const distance = (el: Element) => {
      const { top, bottom, height: size } = el.getBoundingClientRect();
      if (!size) return Number.MAX_SAFE_INTEGER;
      return bottom < 0 ? -bottom : Math.max(top - height, 0);
    };
    return new Set(
      Array.from(items, (el) => [el, distance(el)] as const)
        .sort((a, b) => a[1] - b[1])
        .map(([el]) => el)
    );
  }

  private queueFrame(): void {
    if (this.frameQueued) return;
    this.frameQueued = true;
    const view = this.doc.defaultView!;
    const next = () => {
      this.frameQueued = false;
      this.frame += 1;
      this.spent = 0;
      if (this.roots.size || this.items.size || this.feedStale) this.run();
    };
    if (view.requestAnimationFrame) view.requestAnimationFrame(next);
    else view.setTimeout(next, 16);
  }

  private queueBacklog(): void {
    if (this.backlogQueued) return;
    this.backlogQueued = true;
    const view = this.doc.defaultView!;
    const afterPaint = () =>
      view.setTimeout(() => {
        this.backlogQueued = false;
        if (this.pending()) this.run(true);
      });
    if (view.requestAnimationFrame) view.requestAnimationFrame(afterPaint);
    else view.setTimeout(afterPaint, 16);
  }

  // Cleaning up after removed nodes changes nothing on screen, so it can wait.
  private queueIdle(): void {
    if (this.idleQueued) return;
    this.idleQueued = true;
    const view = this.doc.defaultView!;
    const work = () => {
      this.idleQueued = false;
      const end = performance.now() + 5;
      for (const gone of this.removed) {
        this.removed.delete(gone);
        this.checkIds(gone);
        if (performance.now() > end) break;
      }
      this.prune();
      if (this.pending()) this.run();
      if (this.removed.size) this.queueIdle();
    };
    if (view.requestIdleCallback) view.requestIdleCallback(work, { timeout: 500 });
    else view.setTimeout(work, 50);
  }

  private reset(): void {
    this.doc.querySelectorAll(`[${MARK}]`).forEach((el) => this.addMarked(el));
    this.roots.add(this.doc.documentElement);
  }

  private inFeed(el: Element): boolean {
    return this.lists.some((list) => list.contains(el));
  }

  private pageOf(element: Element): string {
    const container = element.parentElement && this.feeds.has(element.parentElement) ? element.parentElement : element.closest(MAIN);
    // Menus, columns and dialogs are not part of a page.
    return container ? this.pages.of(container, this.frame) : this.doc.location.pathname;
  }

  private updateFeed(): void {
    this.feedStale = false;
    this.lists = this.lists.filter((list) => list.isConnected);
    const fresh = this.findFeeds().filter((list) => !this.lists.includes(list));
    if (!fresh.length) return;
    for (const list of fresh) {
      this.feeds.add(list);
      this.lists.push(list);
    }
    this.reset();
  }

  private findFeeds(): Element[] {
    const found = new Set<Element>();
    // The groups feed says what it is.
    for (const list of this.doc.querySelectorAll('[role="feed"]')) {
      if (list.childElementCount && Array.from(list.children).every(holdsOnePost)) found.add(list);
    }
    for (const heading of this.doc.querySelectorAll('h2, h3')) {
      if (!LABELS.feed.has(normalize(heading.textContent))) continue;
      this.headingParent = heading.parentElement;
      // The neighbour with the most posts wins; before any has loaded, the one with the most children.
      const lists = Array.from(heading.parentElement!.children)
        .filter((el) => el.tagName === 'DIV' && el.getAttribute('aria-hidden') !== 'true' && el.childElementCount)
        .filter((el) => Array.from(el.children).every(holdsOnePost))
        .map((el) => ({ el, posts: Array.from(el.children).filter(hasPost).length }))
        .sort((a, b) => b.posts - a.posts || b.el.childElementCount - a.el.childElementCount);
      if (lists[0]) found.add(lists[0].el);
    }
    // Unknown language, page by page: the container with the most children that each hold a post,
    // among the posts no known feed accounts for. A dialog's comments are not a feed.
    const known = [...found, ...this.lists];
    const answered = new Set(known.map((list) => list.closest(MAIN)));
    const mains = Array.from(this.doc.querySelectorAll(MAIN));
    if (found.size && mains.every((main) => answered.has(main))) return Array.from(found);
    const pages = new Map<Element | null, Map<Element, Set<Element>>>();
    const posts = [...this.doc.querySelectorAll(LIKE), ...outermost(this.doc.querySelectorAll(UNIT), UNIT)];
    for (const post of posts) {
      const main = post.closest(MAIN);
      if (post.closest('[role="dialog"]') || known.some((list) => list.contains(post))) continue;
      if (main ? answered.has(main) : found.size) continue;
      const children = pages.get(main) ?? new Map<Element, Set<Element>>();
      pages.set(main, children);
      for (let node = post; node.parentElement && node !== this.doc.body; node = node.parentElement) {
        const set = children.get(node.parentElement) ?? new Set<Element>();
        children.set(node.parentElement, set.add(node));
      }
    }
    for (const children of pages.values()) {
      let best: Element | null = null;
      let most = 1;
      for (const [container, set] of children) {
        if (set.size > most && !known.some((list) => container.contains(list))) [best, most] = [container, set.size];
      }
      if (best) found.add(best);
    }
    return Array.from(found);
  }

  private scan(root: Element, path: string): void {
    if (!root.isConnected) return;
    const each = (selector: string, run: (el: Element) => void) => {
      if (root.matches(selector)) run(root);
      root.querySelectorAll(selector).forEach(run);
    };
    const add = (el: Element) => this.queue(el);
    for (const list of this.lists) {
      if (root.contains(list)) Array.from(list.children).forEach(add);
      else if (list.contains(root)) {
        let child = root;
        while (child.parentElement !== list) child = child.parentElement!;
        add(child);
      }
    }
    const units = unitSelector(path);
    const found: Element[] = [];
    each(units, (el) => found.push(el));
    const loose = outermost(found, units).filter((el) => !this.inFeed(el));
    loose.forEach(add);
    // Posts or a feed heading showing up outside the known feeds mean there may be another.
    if (root !== this.doc.documentElement && !this.inFeed(root)) {
      let heading = false;
      each('h2, h3', (el) => (heading ||= LABELS.feed.has(normalize(el.textContent))));
      if (heading || hasPost(root) || root.matches('[role="feed"]') || root.querySelector('[role="feed"]')) {
        this.feedStale = true;
      }
    }
    each(`[${MARK}]`, (el) => this.addMarked(el));
    each(STORIES, add);
    each(COLUMN, add);
    each(MAIN, add);
    if (isReels(this.doc.location.pathname)) this.scanReels(root);
    const market = new Map<Element | null, boolean>();
    each('a[href] img', (img) => {
      const main = img.closest(MAIN);
      if (!market.has(main)) market.set(main, this.pageOf(img).startsWith('/marketplace'));
      if (!market.get(main)) return;
      const card = this.findCard(img);
      this.cards.add(card);
      add(card);
    });
  }

  private scanReels(root: Element): void {
    // Earlier pages stay in the document, so the first main may not be the one in front.
    if (!this.reels || !isDisplayed(this.reels)) {
      const mains = Array.from(this.doc.querySelectorAll(MAIN)).filter(isDisplayed);
      this.reels = mains.map(findReels).find(Boolean) ?? null;
    }
    const list = this.reels;
    if (!list) return;
    if (root.contains(list)) Array.from(list.children).forEach((card) => this.queue(card));
    else if (list.contains(root) && root !== list) {
      let card = root;
      while (card.parentElement !== list) card = card.parentElement!;
      this.items.add(card);
    }
  }

  // An ad still arriving is taken out and the next reel takes its place. One that fills most of the
  // screen is never pulled from under the viewer.
  private judgeReel(card: Element, context: Context): void {
    const labelled = isReelAd(card, context.lang);
    const authors = reelAuthors(card);
    if (labelled) this.adReels.set(card, authors);
    // Parts of a card come and go; only links to somebody else mean another reel.
    else if (authors.length && !authors.some((author) => this.adReels.get(card)?.includes(author))) this.adReels.delete(card);

    if (!context.settings.removeSponsored || !this.adReels.has(card)) return this.mark(card, null);
    const marked = card.getAttribute(MARK);
    if (marked === '') return this.mark(card, 'removeSponsored');

    const list = card.parentElement!;
    const view = list.getBoundingClientRect();
    const { top, bottom } = card.getBoundingClientRect();
    const covers = Math.min(bottom, view.bottom) - Math.max(top, view.top);
    const above = marked === null && top < view.top;
    // Above and no longer labelled means it is leaving: removing it now would pull the list under a running scroll.
    // A filter the user has just switched on applies to the reel on screen too.
    if (marked === null && !this.asked.has('removeSponsored') && (covers > view.height / 2 || (above && !labelled))) return;

    const staying = above ? this.nextReel(card) : null;
    const place = staying?.getBoundingClientRect().top;
    // With nothing after it, removing it would bounce the viewer back, so it only goes blank.
    this.mark(card, 'removeSponsored', card.nextElementSibling ? '' : BLANK);
    card.querySelectorAll('video').forEach((video) => video.pause());
    if (!staying) return;
    list.scrollTop += staying.getBoundingClientRect().top - place!;
    // The scroll was heading for the ad; send it on to the reel before.
    let before = card.previousElementSibling;
    while (before?.hasAttribute(MARK)) before = before.previousElementSibling;
    (before ?? staying).scrollIntoView?.({ behavior: 'smooth' });
  }

  private nextReel(card: Element): Element | null {
    let next = card.nextElementSibling;
    while (next?.hasAttribute(MARK)) next = next.nextElementSibling;
    return next;
  }

  // Facebook's controls may scroll to the card that is hidden, which goes nowhere. They are told apart
  // by position, not by their names, which are translated.
  private onClick = (event: Event) => {
    const button = (event.target as Element).closest?.(BUTTON);
    const list = this.reels;
    const main = list?.parentElement;
    if (!button || !list || !main?.contains(button) || list.contains(button)) return;
    for (let box = button.parentElement; box && !box.contains(list); box = box.parentElement) {
      const pair = box.querySelectorAll(BUTTON);
      if (pair.length === 2) return this.stepOver(pair[0] === button ? -1 : 1);
      if (pair.length > 2) return;
    }
    const controls = Array.from(main.querySelectorAll(BUTTON)).filter((el) => !list.contains(el));
    // Alone at the first card, it can only be "next".
    if (controls.length === 1 && list.scrollTop < 2) this.stepOver(1);
  };

  private onKey = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && !(event.target as Element).closest?.('input, textarea, [contenteditable="true"]')) this.stepOver(step);
  };

  private stepOver(step: number): void {
    const list = this.reels;
    if (!list?.isConnected) return;
    const top = list.getBoundingClientRect().top;
    const cards = Array.from(list.children);
    let index = cards.findIndex((card) => card.getBoundingClientRect().bottom > top + 2);
    if (index < 0 || !cards[index + step]?.hasAttribute(MARK)) return;
    while (cards[index + step]?.hasAttribute(MARK)) index += step;
    const from = list.scrollTop;
    this.doc.defaultView!.setTimeout(() => {
      if (list.scrollTop === from) cards[index + step]?.scrollIntoView({ behavior: 'smooth' });
    }, 400);
  }

  private findCard(img: Element): Element {
    let node: Element = img.closest('a')!;
    for (let depth = 0; depth < 4; depth++) {
      const parent = node.parentElement;
      // A card holds one picture and never a page or a feed.
      if (!parent || parent.matches('[role="main"], [role="feed"], body') || parent.querySelector('[role="main"], [role="feed"]')) break;
      if (parent.querySelectorAll('a[href] img').length > 1) break;
      node = parent;
    }
    return node;
  }

  private evaluate(item: Element, context: Context): void {
    this.forgetReferences(item);
    const list = item.parentElement && this.feeds.has(item.parentElement) ? item.parentElement : null;
    const path = this.pageOf(item);
    const watched: Context = { ...context, path, onReference: (id, target) => this.remember(item, id, target) };
    const units = unitSelector(path);

    if (item.matches(COLUMN)) {
      const block = context.settings.removeRightColumnAds ? findRightColumnAd(item) : null;
      this.markSections(item, block ? [[block, 'removeRightColumnAds']] : []);
    } else if (item.matches(MAIN)) {
      const found = isFriends(path) ? findFriendSections(item) : [];
      const sections = found.filter(([, reason]) => context.settings[reason]);
      this.markSections(item, sections);
    } else if (item.parentElement && item.parentElement === this.reels) {
      this.judgeReel(item, context);
    } else if (this.cards.has(item) && (!path || path.startsWith('/marketplace'))) {
      const hide = context.settings.removeMarketplace && hasSponsoredLabel(item, watched);
      this.mark(item, hide ? 'removeMarketplace' : null);
    } else if (list) {
      const single = holdsOnePost(item);
      if (!single) this.feedStale = true;
      this.judge(item, single ? classify(item, watched) : null);
    } else if (item.matches(units) && !this.inFeed(item)) {
      // A unit inside another is decided by the outer one.
      if (item.parentElement?.closest(units)) this.mark(item, null);
      else this.judge(item, classify(item, watched));
    } else if (item.matches(STORIES) && this.isStories(item)) {
      this.mark(item, context.settings.removeStories ? 'removeStories' : null);
    } else if (item.hasAttribute(MARK)) {
      this.mark(item, null);
    }
    // Shown before the page was even known does not count as read.
    const post = path ? undefined : this.posts.get(item);
    if (post) post.frame = undefined;
  }

  private markSections(owner: Element, sections: [Element, HiddenReason][]): void {
    owner.querySelectorAll(`[${MARK}]`).forEach((el) => {
      if (this.owners.get(el) === owner && !sections.some(([section]) => section === el)) this.mark(el, null);
    });
    for (const [section, reason] of sections) {
      this.owners.set(section, owner);
      this.mark(section, reason);
    }
  }

  private judge(item: Element, reason: HiddenReason | null): void {
    if (this.corrections !== this.pages.corrections) {
      this.corrections = this.pages.corrections;
      this.readSince = this.frame;
      // Every other verdict made under the old label is in doubt too.
      this.reset();
    }
    const author = findAuthor(item);
    let post = this.posts.get(item);
    // Another author, or a module where a post was, means the node was given something else.
    if (post?.author && (author ? author !== post.author : MODULES.has(reason!))) post = undefined;
    post ??= {};
    this.posts.set(item, post);
    post.author ??= author;
    // Emptied by the list: whatever is drawn next has not been read yet.
    if (!item.querySelector(CONTENT)) post.frame = undefined;

    if (!reason) {
      if (item.querySelector(CONTENT)) post.frame ??= this.frame;
      this.mark(item, null);
    } else if (!post.hidden && post.frame !== undefined && post.frame >= this.readSince && !this.asked.has(reason) && this.isBeingRead(item, post.frame)) {
      this.waitUntilOutOfView(item);
    } else {
      post.frame = undefined;
      this.mark(item, reason);
    }
  }

  /** It was painted unmarked and is still on screen. */
  private isBeingRead(item: Element, frame: number): boolean {
    if (frame === this.frame || !this.doc.defaultView!.IntersectionObserver) return false;
    const { top, bottom, height } = item.getBoundingClientRect();
    return height > 0 && bottom > 0 && top < this.doc.defaultView!.innerHeight;
  }

  private waitUntilOutOfView(item: Element): void {
    this.reading ??= new (this.doc.defaultView!.IntersectionObserver)((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) continue;
        this.reading!.unobserve(entry.target);
        this.items.add(entry.target);
      }
      if (this.pending()) this.run();
    });
    this.reading.observe(item);
  }

  private isStories(el: Element): boolean {
    // Only the outermost tray is marked, so it counts once.
    if (el.parentElement?.closest('[data-pagelet="Stories"]')) return false;
    return el.getAttribute('data-pagelet') === 'Stories' || LABELS.stories.has(normalize(el.getAttribute('aria-label')));
  }

  private mark(el: Element, reason: HiddenReason | null, value = ''): void {
    if (!reason) {
      this.reasons.delete(el);
      el.removeAttribute(MARK);
    } else {
      this.reasons.set(el, reason);
      const post = this.posts.get(el) ?? {};
      this.posts.set(el, post);
      post.hidden = true;
      if (!post.counted) {
        post.counted = true;
        this.unsaved += 1;
      }
      if (el.getAttribute(MARK) !== value) el.setAttribute(MARK, value);
    }
  }

  private remember(item: Element, id: string, target: Element | null): void {
    const reference = this.references.get(id) ?? { target, items: new Set<Element>() };
    reference.target = target;
    reference.items.add(item);
    this.references.set(id, reference);
    if (target) this.referenced.set(target, id);
    const ids = this.referencesOf.get(item) ?? new Set<string>();
    this.referencesOf.set(item, ids.add(id));
  }

  private forgetReferences(item: Element): void {
    this.referencesOf.get(item)?.forEach((id) => {
      const reference = this.references.get(id);
      reference?.items.delete(item);
      if (reference && !reference.items.size) this.references.delete(id);
    });
    this.referencesOf.delete(item);
  }

  private checkId(id: string | null): void {
    const reference = id ? this.references.get(id) : undefined;
    if (reference && this.doc.getElementById(id!) !== reference.target) {
      reference.items.forEach((item) => this.items.add(item));
    }
  }

  /** Only ids inside what was added or removed can have changed meaning. */
  private checkIds(subtree: Element): void {
    // The whole document is judged afresh anyway.
    if (!this.references.size || subtree === this.doc.documentElement) return;
    this.checkId(subtree.getAttribute('id'));
    subtree.querySelectorAll('[id]').forEach((el) => this.checkId(el.id));
  }

  // A few per slice, so posts that left the page are released without ever walking them all at once.
  private prune(): void {
    for (let i = 0; i < 20; i++) {
      const next = this.pruning.next();
      if (next.done) {
        this.pruning = this.referencesOf.keys();
        return;
      }
      if (!next.value.isConnected) this.forgetReferences(next.value);
    }
  }
}
