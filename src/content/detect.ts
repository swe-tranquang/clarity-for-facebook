import type { ExtensionSettings, HiddenReason } from '@/types';
import { adWords, LABELS, lacksWord, normalize, visibleText } from './text';

export interface Context {
  settings: ExtensionSettings;
  muted: (text: string) => boolean;
  path: string;
  /** The page's <html lang>. */
  lang: string;
  /** Every id a verdict followed, found or not, so it can be judged again when that changes. */
  onReference?: (id: string, target: Element | null) => void;
}

const NAME = '[data-ad-rendering-role="profile_name"]';
const MESSAGE =
  '[data-ad-rendering-role="story_message"], [data-ad-preview="message"], [data-ad-comet-preview="message"]';
const ACTIONS = ['like', 'comment', 'share'].map((kind) => `[data-ad-rendering-role="${kind}_button"]`).join(', ');
const MENU = '[aria-haspopup="menu"]';
// Reliable signs that a post's own content has started: its message, attachment, actions or a nested post.
const CONTENT = `${MESSAGE}, ${ACTIONS}, [data-ad-rendering-role="meta"], [data-ad-rendering-role="title"], [data-ad-rendering-role="image"], [role="article"], form`;

/** Inside an article that is not the post itself: a share, an attachment or a comment. */
function isNested(el: Element, unit: Element): boolean {
  for (let node = el.parentElement; node && node !== unit; node = node.parentElement) {
    // The post's own article holds its action bar.
    if (node.matches('[role="article"]:not([aria-posinset])') && !node.querySelector(ACTIONS)) return true;
  }
  return false;
}

const own = (unit: Element, selector: string) =>
  Array.from(unit.querySelectorAll(selector)).filter((el) => !isNested(el, unit));

interface Header {
  name: Element;
  /** Header elements after the author's name starts, so avatars are excluded. */
  elements: Element[];
}

const follows = (from: Element, element: Element) =>
  from === element || Boolean(from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);

/** The outer post's own author, or null when what was found may belong to something shared inside it. */
export function findName(unit: Element): Element | null {
  const name = own(unit, `${NAME}, h2, h3, h4`).find((el) => el.matches(NAME) || el.querySelector('a[href]'));
  if (!name) return null;
  const late = Array.from(unit.querySelectorAll(CONTENT)).some((el) => !el.contains(name) && !follows(name, el));
  return late ? null : name;
}

/**
 * The outer post's header, proven by its "..." button following the author in the same row.
 * Without that the name may belong to a share drawn before the post's own header, so nothing is concluded.
 */
function findHeader(unit: Element): Header | null {
  const name = findName(unit);
  if (!name) return null;

  let node: Element = name;
  for (let depth = 0; depth < 8 && node !== unit; depth++) {
    const parent: Element | null = node.parentElement;
    if (!parent || parent.querySelector(MESSAGE) || parent.querySelector(ACTIONS)) break;
    if (Array.from(parent.querySelectorAll(NAME)).some((other) => !name.contains(other) && !other.contains(name))) break;
    node = parent;
    if (own(node, MENU).some((menu) => !name.contains(menu) && follows(name, menu))) {
      return { name, elements: Array.from(node.querySelectorAll('*')).filter((el) => follows(name, el)) };
    }
  }
  return null;
}

/** Who wrote the post, once that is certain. */
export const findAuthor = (unit: Element): string | undefined => findHeader(unit)?.name.textContent ?? undefined;

const isSponsored = (text: string | null | undefined) => LABELS.sponsored.has(normalize(text));

/** For the label that stands where the post time goes, which may also just say "Ad". */
const isAdLabel = (text: string | null | undefined, lang: string) =>
  isSponsored(text) || adWords(lang).has(normalize(text));

function resolve(element: Element, id: string, context: Context): Element | null {
  const target = element.ownerDocument.getElementById(id);
  context.onReference?.(id, target);
  return target;
}

function labelledByAd(element: Element, context: Context): boolean {
  const ids = element.getAttribute('aria-labelledby')?.split(/\s+/).filter(Boolean) ?? [];
  const texts: string[] = [];
  for (const id of ids) {
    const target = resolve(element, id, context);
    if (!target) continue;
    const text = target.childElementCount ? visibleTextWithin(target) : (target.textContent ?? '');
    if (isAdLabel(text, context.lang) || isAdLabel(target.getAttribute('aria-label'), context.lang)) return true;
    texts.push(text);
  }
  return texts.length > 1 && isAdLabel(texts.join(' '), context.lang);
}

// The time or "Ad" is drawn as <svg><use>, pointing through other <use>s to a <text> elsewhere.
function useText(use: Element, context: Context): string | null {
  const seen = new Set<string>();
  let current: Element | null = use;
  while (current && seen.size < 100) {
    const href: string =
      current.getAttribute('href') ?? current.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? '';
    const id = href.startsWith('#') ? href.slice(1) : '';
    if (!id || seen.has(id)) return null;
    seen.add(id);
    const target: Element | null = resolve(use, id, context);
    if (!target) return null;
    const text = target.localName === 'text' ? target : target.querySelector('text');
    if (text) return text.textContent;
    current = target.localName === 'use' ? target : target.querySelector('use');
  }
  return null;
}

// A label target usually lives in a hidden container, so only hiding inside it counts.
function visibleTextWithin(target: Element): string {
  return Array.from(target.childNodes, (node) =>
    node.nodeType === Node.ELEMENT_NODE ? visibleText(node as Element) : (node.textContent ?? '')
  ).join('');
}

function headerIsSponsored({ name, elements }: Header, context: Context): boolean {
  // A group member's name is a header link too.
  const outside = elements.filter((el) => !name.contains(el) && !el.closest('a[href*="/user/"]'));
  return outside.some((el) => {
    if (isSponsored(el.getAttribute('aria-label'))) return true;
    const inLink = Boolean(el.closest('a'));
    if (el.hasAttribute('aria-labelledby') && (inLink || el.querySelector('a, use')) && labelledByAd(el, context)) {
      return true;
    }
    if (inLink && el.localName === 'use') return isAdLabel(useText(el, context), context.lang);
    if (el.localName === 'a') {
      if (/\/ads\/about/.test(el.getAttribute('href') ?? '')) return true;
      return (el.textContent?.length ?? 0) <= 300 && isSponsored(visibleText(el));
    }
    return !el.childElementCount && !inLink && isSponsored(el.textContent) && isSponsored(visibleText(el));
  });
}

/** For cards without a post header (search results, marketplace). */
export function hasSponsoredLabel(card: Element, context: Context): boolean {
  return Array.from(card.querySelectorAll('*')).some((el) => {
    if (el.closest(MESSAGE)) return false;
    if (isSponsored(el.getAttribute('aria-label'))) return true;
    if (el.hasAttribute('aria-labelledby') && labelledByAd(el, context)) return true;
    return !el.childElementCount && isSponsored(el.textContent);
  });
}

const linkCount = (unit: Element, part: string) => own(unit, `a[href*="${part}"]`).length;

function hasHeading(unit: Element, labels: Set<string>): boolean {
  if (own(unit, 'h2, h3, h4, [role="heading"]').some((heading) => labels.has(normalize(heading.textContent)))) {
    return true;
  }
  return own(unit, '[role="region"][aria-label]').some((region) => labels.has(normalize(region.getAttribute('aria-label'))));
}

/** Feed modules that are not posts. */
function moduleReason(unit: Element): HiddenReason | null {
  if (unit.querySelector(`${NAME}, ${MESSAGE}, [data-ad-rendering-role="like_button"]`)) return null;
  // An author heading that is not a module title means this is a post.
  const author = findName(unit);
  const titles = [LABELS.peopleYouMayKnow, LABELS.reels, LABELS.groupSuggestions, LABELS.suggested];
  if (author && !titles.some((labels) => labels.has(normalize(author.textContent)))) return null;
  if (linkCount(unit, '/friends/') >= 2 && hasHeading(unit, LABELS.peopleYouMayKnow)) return 'removePeopleYouMayKnow';
  if (linkCount(unit, '/reel/') >= 2 && hasHeading(unit, LABELS.reels)) return 'removeReels';
  // The group carousel often has no heading at all.
  if (
    (linkCount(unit, '/groups/discover') && linkCount(unit, '/groups/') >= 3) ||
    (linkCount(unit, '/groups/') >= 2 && hasHeading(unit, LABELS.groupSuggestions))
  ) {
    return 'removeGroupSuggestions';
  }
  if (hasHeading(unit, LABELS.suggested)) return 'removeSuggested';
  return null;
}

const isHomeFeed = (path: string) => path === '/' || path === '/home.php';
const isGroupsFeed = (path: string) => /^\/groups\/feed\/?$/.test(path);

const isShare = (unit: Element, name: Element) =>
  Array.from(unit.querySelectorAll(NAME)).some((other) => !name.contains(other) && !other.contains(name));

const GROUP_LINK = 'a[href*="/groups/"]';

/** "Name · Follow": the shape of the button where its word is not known. A badge has no dot before it. */
function followsDot(name: Element, button: Element): boolean {
  for (let node = button; node !== name; node = node.parentElement!) {
    let before = node.previousSibling;
    while (before && !before.textContent?.trim()) before = before.previousSibling;
    if (before) return /[·⋅•]$/.test(before.textContent!.trim());
  }
  return false;
}

const dotButton = (name: Element) =>
  Array.from(name.querySelectorAll('[role="button"]')).some(
    (el) => visibleText(el).trim() && followsDot(name, el)
  );

/** A post from a group the user has not joined. */
function isUnjoined(unit: Element, { name, elements }: Header, context: Context): boolean {
  if (!isHomeFeed(context.path) && !isGroupsFeed(context.path)) return false;
  // Only the line above the outer author, or its header: a shared post may carry the same words.
  const label = own(unit, 'span').some(
    (el) =>
      !el.childElementCount &&
      (elements.includes(el) || !follows(name, el)) &&
      LABELS.publicGroup.has(normalize(el.textContent))
  );
  if (label) return true;
  if (isShare(unit, name)) return false;
  // By shape where the word is unknown: a group's name with a button on it.
  if (lacksWord(context.lang, 'join')) return Boolean(name.querySelector(GROUP_LINK)) && dotButton(name);
  return Array.from(name.querySelectorAll('[role="button"]')).some((el) => LABELS.join.has(normalize(el.textContent)));
}

function isSuggested(unit: Element, { name, elements }: Header, context: Context): boolean {
  const labelled = elements.some(
    (el) => !el.childElementCount && !el.closest('a') && LABELS.suggested.has(normalize(el.textContent))
  );
  if (labelled) return true;
  // On a profile or page timeline, "Follow" says nothing about the post.
  if (!isHomeFeed(context.path) || isShare(unit, name)) return false;
  if (elements.some((el) => el.matches(GROUP_LINK))) return false;
  // By shape only where the word is unknown: "and 3 others" is a button with words too.
  if (lacksWord(context.lang, 'follow')) return dotButton(name);
  return elements.some(
    (el) => el.getAttribute('role') === 'button' && LABELS.follow.has(normalize(el.textContent))
  );
}

export function classify(unit: Element, context: Context): HiddenReason | null {
  const { settings, path } = context;
  const reason = moduleReason(unit);
  if (reason) return settings[reason as Exclude<HiddenReason, 'mutedWord'>] ? reason : null;

  const header = findHeader(unit);
  if (path.startsWith('/search')) {
    // A card with no author at all is judged whole.
    const sponsored = header
      ? headerIsSponsored(header, context)
      : !unit.querySelector(NAME) && hasSponsoredLabel(unit, context);
    if (settings.removeSearchAds && sponsored) return 'removeSearchAds';
  } else if (header) {
    if (settings.removeSponsored && headerIsSponsored(header, context)) return 'removeSponsored';
  }
  if (header && settings.removeUnjoinedGroups && isUnjoined(unit, header, context)) return 'removeUnjoinedGroups';
  if (header && settings.removeSuggested && isSuggested(unit, header, context)) return 'removeSuggested';

  if (settings.mutedWords.length) {
    const messages = Array.from(unit.querySelectorAll(MESSAGE), (el) => el.textContent ?? '');
    if (messages.some(context.muted)) return 'mutedWord';
  }
  return null;
}

export type FriendsReason = 'removeFriendRequests' | 'removePeopleYouMayKnow';

/** The two sections of /friends, told apart by where their links go, else by their heading. */
export function findFriendSections(main: Element): [Element, FriendsReason][] {
  const headings = Array.from(main.querySelectorAll('h2'));
  const sections: [Element, FriendsReason][] = [];
  for (const heading of headings) {
    let section: Element = heading;
    while (section.parentElement && section.parentElement !== main) {
      const parent: Element = section.parentElement;
      if (headings.some((other) => other !== heading && parent.contains(other))) break;
      section = parent;
      // Alone, a section ends where its cards do: climbing on would take the whole page.
      if (headings.length === 1 && section.querySelectorAll('[role="button"]').length >= 2) break;
    }
    if (section === heading || section.querySelector('[role="navigation"]')) continue;
    if (headings.length === 1 && section.querySelectorAll('[role="button"]').length < 2) continue;
    const title = normalize(heading.textContent);
    const requests = section.querySelector('a[href*="/friends/requests"]');
    const suggestions = section.querySelector('a[href*="/friends/suggestions"]');
    if (requests && !suggestions) sections.push([section, 'removeFriendRequests']);
    else if (suggestions && !requests) sections.push([section, 'removePeopleYouMayKnow']);
    else if (LABELS.friendRequests.has(title)) sections.push([section, 'removeFriendRequests']);
    else if (LABELS.peopleYouMayKnow.has(title)) sections.push([section, 'removePeopleYouMayKnow']);
  }
  return sections;
}

/** The snapping scroller of the Reels viewer; the cards are its children. */
export function findReels(main: Element): Element | null {
  const scroller = Array.from(main.children).find((el) => {
    const style = getComputedStyle(el);
    return /auto|scroll/.test(style.overflowY) && !['', 'none'].includes(style.getPropertyValue('scroll-snap-type'));
  });
  return scroller ?? null;
}

const CAPTION = `${MESSAGE}, [data-ad-preview], [data-ad-comet-preview], [role="article"], ul, form, a, [role="button"], div[dir="auto"]`;
const REEL_AUTHOR = 'a[href]:not([href*="/reel/"]):not([href*="/hashtag/"])';

/** Who the card's links point to, without the tracking that varies between renders. */
export const reelAuthors = (card: Element) =>
  Array.from(card.querySelectorAll(REEL_AUTHOR), (link) => {
    const [path, query] = link.getAttribute('href')!.split('?');
    return `${path}?${new URLSearchParams(query).get('id') ?? ''}`;
  });

/** "Ad" counts only as the one bare label after the author's link, never in a caption or comments. */
export function isReelAd(card: Element, lang: string): boolean {
  const labels = Array.from(card.querySelectorAll('span')).filter((label) => {
    if (label.childElementCount || !isAdLabel(label.textContent, lang)) return false;
    // Live, the label has a box to itself; beside other words it is the start of a caption.
    if (normalize(label.parentElement!.textContent) !== normalize(label.textContent)) return false;
    // The card itself may sit in a button or list; only what is inside it says where the label is.
    const block = label.closest(CAPTION);
    if (block && block !== card && card.contains(block)) return false;
    // By place, never by length: author, label and a caption of any size can share one box.
    let row: Element = label;
    for (let depth = 0; depth < 3 && row !== card; depth++) {
      row = row.parentElement!;
      const author = row.querySelector(REEL_AUTHOR);
      if (author) return Boolean(author.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING);
    }
    return false;
  });
  return labels.length === 1;
}

/** The sponsored block in the right column, without contacts or birthdays. */
export function findRightColumnAd(column: Element): Element | null {
  const headings = Array.from(column.querySelectorAll('h2, h3, h4, [role="heading"]'));
  const heading = headings.find((el) => isSponsored(el.textContent));
  if (!heading) return null;

  const holdsOnlyAds = (el: Element) =>
    el !== column &&
    !headings.some((other) => other !== heading && !heading.contains(other) && el.contains(other)) &&
    !el.querySelector('a[href*="/messages/"], a[href*="/events/birthdays"]');
  const outbound = 'a[href*="l.facebook.com/l.php"], a[href^="http"]:not([href*="facebook.com"])';

  let block = heading.parentElement;
  while (block && holdsOnlyAds(block) && !block.querySelector(outbound)) block = block.parentElement;
  if (!block || !holdsOnlyAds(block)) return null;
  for (let parent = block.parentElement; parent && holdsOnlyAds(parent); parent = parent.parentElement) {
    const others = Array.from(parent.children).filter((child) => child !== block);
    if (others.some((child) => child.textContent?.trim() && !child.querySelector(outbound))) break;
    block = parent;
  }
  return block;
}
