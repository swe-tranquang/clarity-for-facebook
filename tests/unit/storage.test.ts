import { beforeEach, describe, expect, it, vi } from 'vitest';

const store: Record<string, unknown> = {};
const local: Record<string, unknown> = {};
let writes = 0;
let broken = false;

vi.mock('webextension-polyfill', () => ({
  default: {
    // Stands in for the background script.
    runtime: {
      sendMessage: async (message: { change: never }) => (await import('@/background/writes')).writeSettings(message.change),
    },
    storage: {
      local: {
        get: async (key: string) => ({ [key]: local[key] }),
        set: async (items: Record<string, unknown>) => void Object.assign(local, items),
      },
      sync: {
        get: async (key: string) => {
          if (broken) throw new Error('storage is unavailable');
          return { [key]: store[key] };
        },
        set: async (items: Record<string, unknown>) => {
          writes += 1;
          Object.assign(store, items);
        },
      },
      onChanged: { addListener: () => {} },
    },
  },
}));

const { StorageService } = await import('@/utils/storage');

const importing = (settings: unknown) => StorageService.importSettings({ settings } as never);

beforeEach(() => {
  delete store.clarity_settings;
  writes = 0;
  broken = false;
});

describe('settings storage', () => {
  it('turns everything on for a new install', async () => {
    const settings = await StorageService.getSettings();
    expect(settings).toMatchObject({ cleanMode: true, removeSponsored: true, revealHidden: false, mutedWords: [] });
  });

  it('respects a stored cleanMode of false', async () => {
    store.clarity_settings = { cleanMode: false };
    expect((await StorageService.getSettings()).cleanMode).toBe(false);
  });

  it('8: reports an unreadable store instead of answering with defaults', async () => {
    broken = true;
    await expect(StorageService.getSettings()).rejects.toThrow();
    await expect(StorageService.exportSettings()).rejects.toThrow();
  });

  it('merges concurrent changes from separate pages', async () => {
    await Promise.all([
      StorageService.updateSettings({ mutedWords: ['mine'] }),
      StorageService.updateSettings({ removeReels: false }),
    ]);
    expect(store.clarity_settings).toMatchObject({ mutedWords: ['mine'], removeReels: false });
  });

  it('keeps the queue going after a failed write', async () => {
    await expect(StorageService.updateSettings({ removeReels: 'no' } as never)).rejects.toThrow();
    await expect(StorageService.updateSettings({ removeReels: false })).resolves.toMatchObject({ removeReels: false });
  });

  it('writes once per save', async () => {
    await StorageService.resetSettings();
    expect(writes).toBe(1);
  });

  it('imports known keys and ignores the rest', async () => {
    await importing({ removeReels: false, mutedWords: ['a'], surprise: 1 });
    expect(store.clarity_settings).toMatchObject({ removeReels: false, mutedWords: ['a'], cleanMode: true });
    expect(store.clarity_settings).not.toHaveProperty('surprise');
  });

  it.each([null, 'x', [], { cleanMode: 'no' }, { mutedWords: [1] }, { mutedWords: 'a' }])('rejects %j', async (bad) => {
    await expect(importing(bad)).rejects.toThrow();
    expect(writes).toBe(0);
  });
});

describe('third review', () => {
  it('7: keeps muted words added or removed from two pages at once', async () => {
    await StorageService.updateSettings({ mutedWords: ['crypto'] });
    await Promise.all([StorageService.addMutedWord('casino'), StorageService.addMutedWord('betting')]);
    expect(store.clarity_settings).toMatchObject({ mutedWords: ['crypto', 'casino', 'betting'] });
    await Promise.all([StorageService.removeMutedWord('casino'), StorageService.addMutedWord('Crypto')]);
    expect(store.clarity_settings).toMatchObject({ mutedWords: ['crypto', 'betting'] });
  });

  it.each([{ theme: 'dark' }, {}, { lastUpdated: 1 }])('8: rejects an import with nothing of ours in it: %j', async (settings) => {
    await StorageService.updateSettings({ mutedWords: ['mine'] });
    await expect(StorageService.importSettings({ settings } as never)).rejects.toThrow('Invalid export data');
    expect(store.clarity_settings).toMatchObject({ mutedWords: ['mine'] });
  });

  it('8: still takes a partial older export', async () => {
    await StorageService.importSettings({ settings: { removeReels: false } } as never);
    expect(store.clarity_settings).toMatchObject({ removeReels: false, removeSponsored: true });
  });
});

describe('all-time total', () => {
  it('adds up what several tabs send, and starts over with a reset', async () => {
    const { addHidden } = await import('@/background/writes');
    await StorageService.resetSettings();
    const { since } = await StorageService.getTotal();
    const batch = (add: number, id: string, at = since) => addHidden({ add, id, at });
    await Promise.all([batch(3, 'a:1'), batch(4, 'b:1'), batch(-2, 'a:2'), batch(1.5, 'a:3')]);
    // Sent again because the answer was lost, and counted before a reset.
    await Promise.all([batch(3, 'a:1'), batch(9, 'c:1', since - 1)]);
    expect(await StorageService.getTotal()).toEqual({ count: 7, since });
    expect(local.clarity_total).toEqual({ count: 7, since, resetAt: expect.any(Number), done: ['a:1', 'b:1'] });
    expect(store).not.toHaveProperty('clarity_total');
    await StorageService.resetSettings();
    expect((await StorageService.getTotal()).count).toBe(0);
  });
});
