import { LANGUAGES, type LanguageLabels } from '@/constants/labels';

// Zero-width and bidi characters, plus Arabic vowel marks, which Facebook may or may not render.
const INVISIBLE = /\p{Cf}|\u034F|[\u064B-\u065F]|\u0670/gu;

export function normalize(text: string | null | undefined): string {
  return (text ?? '')
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(/’/g, "'")
    .replace(/[\s·]+/g, ' ')
    .trim()
    .toLowerCase();
}

function collect(key: keyof LanguageLabels): Set<string> {
  return new Set(Object.values(LANGUAGES).flatMap((language) => (language[key] ?? []).map(normalize)));
}

export const LABELS = {
  sponsored: collect('sponsored'),
  ad: collect('ad'),
  suggested: collect('suggested'),
  follow: collect('follow'),
  join: collect('join'),
  peopleYouMayKnow: collect('peopleYouMayKnow'),
  friendRequests: collect('friendRequests'),
  publicGroup: collect('publicGroup'),
  groupSuggestions: collect('groupSuggestions'),
  reels: collect('reels'),
  stories: collect('stories'),
  feed: collect('feed'),
};

const ALIASES: Record<string, string> = { no: 'nb', fil: 'tl', in: 'id', iw: 'he' };
const AD_WORDS = new Map(Object.entries(LANGUAGES).map(([code, words]) => [code, new Set(words.ad.map(normalize))]));

/** The entry for a page's <html lang>, if there is one. */
export function languageOf(lang: string): string | undefined {
  const [base, ...rest] = lang.toLowerCase().split(/[-_]/);
  if (base === 'zh') return rest.some((part) => ['tw', 'hk', 'mo', 'hant'].includes(part)) ? 'zh_TW' : 'zh_CN';
  const code = ALIASES[base] ?? base;
  return AD_WORDS.has(code) ? code : undefined;
}

// Short words mean other things elsewhere, so a known page language narrows them to its own.
export const adWords = (lang: string): Set<string> => AD_WORDS.get(languageOf(lang) ?? '') ?? LABELS.ad;

/** Text as the user reads it: skips hidden decoys and follows CSS flex order. */
export function visibleText(element: Element): string {
  // An icon's description is never on screen.
  if (element.localName === 'title') return '';
  const style = getComputedStyle(element);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.position === 'absolute' ||
    style.opacity === '0' ||
    style.fontSize === '0px'
  ) {
    return '';
  }
  let parts = Array.from(element.childNodes, (node) => {
    if (node.nodeType === Node.TEXT_NODE) return { order: 0, text: node.textContent ?? '' };
    if (node.nodeType !== Node.ELEMENT_NODE) return { order: 0, text: '' };
    const child = node as Element;
    return { order: Number(getComputedStyle(child).order) || 0, text: visibleText(child) };
  });
  if (style.display.endsWith('flex')) parts = parts.sort((a, b) => a.order - b.order);
  return parts.map((part) => part.text).join('');
}

// Latin, Greek and Cyrillic accents only: stripping every mark would break Thai and Japanese.
function fold(text: string): string {
  return normalize(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .normalize('NFC');
}

// Scripts written without spaces (or with attached particles) match as substrings.
const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;

export function createMutedMatcher(words: string[]): (text: string) => boolean {
  const patterns = words
    .map(fold)
    .filter(Boolean)
    .map((word) => {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return UNSPACED.test(word) ? escaped : `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`;
    });
  if (!patterns.length) return () => false;
  const pattern = new RegExp(patterns.join('|'), 'u');
  return (text) => pattern.test(fold(text));
}

/** Whether Follow or Join has a word in the page's language; where it has none, shape decides. */
export const lacksWord = (lang: string, key: 'follow' | 'join'): boolean =>
  lang !== '' && !LANGUAGES[languageOf(lang) ?? '']?.[key]?.length;
