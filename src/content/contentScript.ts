import browser from 'webextension-polyfill';
import { STORAGE_KEYS } from '@/constants';
import { GET_STATS, type ExtensionSettings, type TabStats } from '@/types';
import { StorageService, type Batch } from '@/utils/storage';
import { Engine } from './engine';

const RETRY_MS = [500, 1000, 2000, 4000, 8000, 16000, 30000];
const HOLD_MS = 300;
const SAVE_TOTAL_MS = 10_000;

const engine = new Engine(document, (key) => browser.i18n?.getMessage(key) ?? '');
let started = false;
let changes = 0;
let retry: number | undefined;

// Keeps the feed from painting posts that have not been judged yet.
const root = document.documentElement;
const release = () => root.removeAttribute('data-clarity-loading');
root.setAttribute('data-clarity-loading', '');
setTimeout(release, HOLD_MS);

function use(settings: ExtensionSettings): void {
  clearTimeout(retry);
  if (started) return engine.apply(settings);
  started = true;
  engine.start(settings, release);
}

StorageService.addChangeListener((settings) => {
  changes += 1;
  use(settings);
});

// Nothing is filtered until the user's own settings have been read.
async function load(attempt = 0): Promise<void> {
  const before = changes;
  try {
    const settings = await StorageService.getSettings();
    // A change that arrived while loading is newer.
    if (changes === before) use(settings);
  } catch (error) {
    release();
    if (changes !== before) return;
    if (attempt === 0) console.warn('Clarity: could not read settings', error);
    retry = window.setTimeout(() => void load(attempt + 1), RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]);
  }
}

void load();

const session = Math.random().toString(36).slice(2);
let batches = 0;
// Sent but not confirmed: kept as it is, so that sending it again counts it once.
let unconfirmed: Batch | undefined;
let saving = Promise.resolve();

async function send(): Promise<void> {
  if (!unconfirmed) {
    const add = engine.takeHidden();
    if (!add) return;
    unconfirmed = { add, id: `${session}:${++batches}`, at: Date.now() };
  }
  const batch = unconfirmed;
  try {
    await StorageService.addHidden(batch);
    if (unconfirmed === batch) unconfirmed = undefined;
  } catch {
    // Tried again at the next save.
  }
}

const saveTotal = () => (saving = saving.then(send));

setInterval(() => void saveTotal(), SAVE_TOTAL_MS);
// Sent at once: a leaving page runs nothing that was put off.
window.addEventListener('pagehide', () => void send());

// A reset of the total also drops what this tab had not saved yet.
browser.storage.onChanged.addListener((changes, area) => {
  const total = changes[STORAGE_KEYS.TOTAL];
  const before = total?.oldValue as { since?: number } | undefined;
  const after = total?.newValue as { since?: number; resetAt?: number } | undefined;
  // With nothing stored yet, only a reset writes a time of its own.
  if (area !== 'local' || !total || (before ? before.since === after?.since : !after?.resetAt)) return;
  engine.takeHidden();
  unconfirmed = undefined;
});

async function stats(): Promise<TabStats> {
  // A save under way would be missing from both sides.
  await saving;
  const now = engine.stats();
  const total = await StorageService.getTotal().catch(() => ({ count: 0, since: Date.now() }));
  return { ...now, allTime: total.count + engine.unsavedHidden + (unconfirmed?.add ?? 0), since: total.since };
}

browser.runtime.onMessage.addListener((message: unknown) => {
  if ((message as { type?: string })?.type === GET_STATS) return stats();
  return undefined;
});
