import { afterEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@/constants';
import { feed, post } from '../fixtures';

let failures = 0;
let reads = 0;
type Listener = (changes: object, area: string) => void;
let listeners: Listener[] = [];
const sent: unknown[] = [];
const changed: Listener = (changes, area) => listeners.forEach((listener) => listener(changes, area));

vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: { onMessage: { addListener: () => {} }, sendMessage: async (message: unknown) => sent.push(message) },
    storage: {
      sync: {
        get: async () => {
          reads += 1;
          if (failures-- > 0) throw new Error('storage is unavailable');
          return { clarity_settings: { removeSuggested: false } };
        },
      },
      onChanged: { addListener: (listener: Listener) => listeners.push(listener), removeListener: () => {} },
    },
  },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.resetModules();
  reads = 0;
  listeners = [];
  sent.length = 0;
});

it('keeps trying to read the settings for as long as it takes', async () => {
  vi.useFakeTimers();
  failures = 9;
  document.body.innerHTML = feed(post({ meta: 'Sponsored' }));
  await import('@/content/contentScript');
  await vi.advanceTimersByTimeAsync(180_000);
  expect(reads).toBe(10);
  expect(document.querySelectorAll('[data-clarity]')).toHaveLength(1);
  changed({ clarity_settings: { newValue: { cleanMode: false } } }, 'sync');
});

it('8: filters nothing until the settings have been read, then uses them', async () => {
  vi.useFakeTimers();
  failures = 2;
  document.body.innerHTML = feed(post({ meta: 'Sponsored' }) + post({ follow: 'Follow' }));
  await import('@/content/contentScript');
  await vi.advanceTimersByTimeAsync(100);
  expect(document.querySelectorAll('[data-clarity]')).toHaveLength(0);
  expect(document.documentElement.hasAttribute('data-clarity-enabled')).toBe(false);
  await vi.advanceTimersByTimeAsync(3000);
  expect(reads).toBe(3);
  // Only the ad: the stored choice to keep suggestions is honoured.
  expect(document.querySelectorAll('[data-clarity]')).toHaveLength(1);
  // Stop the engine before the test document is torn down.
  changed({ clarity_settings: { newValue: { cleanMode: false } } }, 'sync');
});

it('a first reset drops what was counted and not yet saved', async () => {
  vi.useFakeTimers();
  failures = 0;
  document.body.innerHTML = feed(post({ meta: 'Sponsored' }));
  await import('@/content/contentScript');
  await vi.advanceTimersByTimeAsync(100);
  changed({ [STORAGE_KEYS.TOTAL]: { newValue: { count: 0, since: 1, resetAt: 1 } } }, 'local');
  await vi.advanceTimersByTimeAsync(11_000);
  expect(sent).toEqual([]);
  changed({ clarity_settings: { newValue: { cleanMode: false } } }, 'sync');
});
