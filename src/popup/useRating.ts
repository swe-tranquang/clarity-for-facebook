import { useEffect, useRef, useState } from 'react';
import browser from 'webextension-polyfill';
import type { ExtensionSettings } from '@/types/settings.types';
import { StorageService } from '@/utils/storage';
import { reviewUrl } from './links';
import type { Stats } from './useTabStats';

// Holds the number of openings that showed the card, or 'done' once answered. Reset and export leave it alone.
const KEY = 'clarity_rating';
const OPENINGS = 3;
const MIN_HIDDEN = 50;
const MIN_AGE = 24 * 60 * 60 * 1000;
// A slow tab must not hold the popup back: the card then waits for another opening.
const PATIENCE = 500;

const read = async (): Promise<unknown> => (await browser.storage.local.get(KEY))[KEY] ?? 0;
const open = (value: unknown): value is number => typeof value === 'number' && value < OPENINGS;
const write = (value: number | 'done') => browser.storage.local.set({ [KEY]: value });
// Every extension page shares this lock, so no two popups take the same opening or write over 'done'.
const locked = <T>(task: () => Promise<T>) => navigator.locks.request(KEY, task) as Promise<T>;

async function due(): Promise<boolean> {
  if (!reviewUrl() || location.search.includes('settings') || !open(await read())) return false;
  const { count, since } = await StorageService.getTotal();
  return count >= MIN_HIDDEN && Date.now() - since >= MIN_AGE;
}

const reserve = (wanted: () => boolean) =>
  locked(async () => {
    const shown = await read();
    if (!wanted() || !open(shown)) return false;
    await write(shown + 1);
    return true;
  });

const suits = (settings: ExtensionSettings, stats: Stats | null | undefined) =>
  settings.cleanMode && !!stats && !(settings.removeSponsored && stats.languageSupported === false) && (stats.allTime ?? 0) >= MIN_HIDDEN;

export function useRating(settings: ExtensionSettings | null, stats: Stats | null | undefined) {
  const [eligible, setEligible] = useState<boolean>();
  // Decided once per opening: the count to show, false for no card, null while undecided.
  const [card, setCard] = useState<number | false | null>(null);
  const asked = useRef(false);
  const expired = useRef(false);

  useEffect(() => {
    due()
      .catch(() => false)
      .then(setEligible);
    const timer = window.setTimeout(() => {
      expired.current = true;
      setCard((now) => now ?? false);
    }, PATIENCE);
    const answered = (changes: Record<string, browser.Storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[KEY]?.newValue === 'done') setCard(false);
    };
    browser.storage.onChanged.addListener(answered);
    return () => {
      window.clearTimeout(timer);
      browser.storage.onChanged.removeListener(answered);
    };
  }, []);

  useEffect(() => {
    if (!settings) return;
    // Once lost it stays away, so the list never moves a second time.
    if (typeof card === 'number' && !suits(settings, stats)) return setCard(false);
    if (card !== null || eligible === undefined) return;
    if (!eligible) return setCard(false);
    if (stats === undefined || asked.current) return;
    if (!suits(settings, stats)) return setCard(false);
    asked.current = true;
    const count = stats!.allTime!;
    reserve(() => !expired.current)
      .catch(() => false)
      .then((ok) => setCard((now) => now ?? (ok && count)));
  }, [card, settings, stats, eligible]);

  const answer = async (rate: boolean) => {
    setCard(false);
    await locked(() => write('done')).catch(() => undefined);
    if (rate) await browser.tabs.create({ url: reviewUrl() });
  };

  return {
    ready: card !== null,
    count: typeof card === 'number' && settings && suits(settings, stats) ? card : null,
    answer,
  };
}
