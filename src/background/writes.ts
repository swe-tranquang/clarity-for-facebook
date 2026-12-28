import browser from 'webextension-polyfill';
import type { ExtensionSettings } from '@/types';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '@/constants';
import { sanitize, StorageService, type Batch, type SettingsWrite, type Total } from '@/utils/storage';

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
export const addWord = (words: string[], word: string) => (words.some((w) => same(w, word)) ? words : [...words, word]);
export const removeWord = (words: string[], word: string) => words.filter((w) => w !== word);

async function next(change: SettingsWrite): Promise<ExtensionSettings> {
  if (change.kind === 'reset') return DEFAULT_SETTINGS;
  if (change.kind === 'update') {
    return sanitize({ ...(await StorageService.getSettings()), ...change.patch }, true);
  }
  if (change.kind === 'addWord' || change.kind === 'removeWord') {
    const current = await StorageService.getSettings();
    const words = change.kind === 'addWord' ? addWord(current.mutedWords, change.word) : removeWord(current.mutedWords, change.word);
    return sanitize({ ...current, mutedWords: words }, true);
  }
  const settings: unknown = change.data?.settings;
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('Invalid export data');
  // Another application's file would otherwise reset everything to the defaults.
  const known = Object.keys(DEFAULT_SETTINGS).some((key) => key !== 'lastUpdated' && key in settings);
  if (!known) throw new Error('Invalid export data');
  return sanitize(settings, true);
}

let queue: Promise<unknown> = Promise.resolve();

function queued<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  // One failed write must not stop the ones behind it.
  queue = result.catch(() => undefined);
  return result;
}

// The last few batch ids, to recognise one sent again because its answer was lost.
const REMEMBERED = 200;

type Stored = Total & { done?: string[]; resetAt?: number };

const saveTotal = (total: Stored) => browser.storage.local.set({ [STORAGE_KEYS.TOTAL]: total });

export const writeSettings = (change: SettingsWrite): Promise<ExtensionSettings> =>
  queued(async () => {
    const settings = { ...(await next(change)), lastUpdated: Date.now() };
    await browser.storage.sync.set({ [STORAGE_KEYS.SETTINGS]: settings });
    if (change.kind === 'reset') await saveTotal({ count: 0, since: Date.now(), resetAt: Date.now() });
    return settings;
  });

// Tabs send what they added, so none overwrites another's count.
export const addHidden = ({ add, id, at }: Batch): Promise<void> =>
  queued(async () => {
    const stored = (await browser.storage.local.get(STORAGE_KEYS.TOTAL))[STORAGE_KEYS.TOTAL] as Stored | undefined;
    const { count, since } = await StorageService.getTotal();
    const done = stored?.done ?? [];
    const resetAt = stored?.resetAt ?? 0;
    if (!Number.isInteger(add) || add <= 0 || at < resetAt || done.includes(id)) return;
    await saveTotal({ count: count + add, since, resetAt, done: [...done, id].slice(-REMEMBERED) });
  });
