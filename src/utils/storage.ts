import browser from 'webextension-polyfill';
import type { ExtensionSettings, ExportData } from '@/types';
import { DEFAULT_SETTINGS, STORAGE_KEYS, EXTENSION_VERSION } from '@/constants';

/** Writes are handled by the background script, one at a time, so no page can overwrite another's change. */
export const WRITE_SETTINGS = 'clarity:write-settings';

export type SettingsWrite =
  | { kind: 'update'; patch: Partial<ExtensionSettings> }
  | { kind: 'addWord'; word: string }
  | { kind: 'removeWord'; word: string }
  | { kind: 'import'; data: ExportData }
  | { kind: 'reset' };

export const ADD_HIDDEN = 'clarity:add-hidden';

/** `id` makes a retry harmless; `at` lets a reset refuse what was counted before it. */
export interface Batch {
  add: number;
  id: string;
  at: number;
}

/** All-time total: a number and the day counting started, kept on this device only. */
export interface Total {
  count: number;
  since: number;
}

/** Known keys of the right type over the defaults; `strict` rejects wrong types instead of skipping them. */
export function sanitize(value: unknown, strict = false): ExtensionSettings {
  const source = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const result: Record<string, unknown> = { ...DEFAULT_SETTINGS, mutedWords: [] };
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
    const given = source[key];
    if (given === undefined) continue;
    const valid = Array.isArray(fallback)
      ? Array.isArray(given) && given.every((word) => typeof word === 'string')
      : typeof given === typeof fallback;
    if (valid) result[key] = Array.isArray(given) ? [...given] : given;
    else if (strict) throw new Error(`Invalid value for "${key}"`);
  }
  return result as ExtensionSettings;
}

const write = (change: SettingsWrite): Promise<ExtensionSettings> =>
  browser.runtime.sendMessage({ type: WRITE_SETTINGS, change });

export class StorageService {
  /** Rejects when storage cannot be read: that is not the same as a new install. */
  static async getSettings(): Promise<ExtensionSettings> {
    const result = await browser.storage.sync.get(STORAGE_KEYS.SETTINGS);
    return sanitize(result[STORAGE_KEYS.SETTINGS]);
  }

  /** Merges the patch into what is stored now and returns the result. */
  static updateSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
    return write({ kind: 'update', patch });
  }

  static addMutedWord(word: string): Promise<ExtensionSettings> {
    return write({ kind: 'addWord', word });
  }

  static removeMutedWord(word: string): Promise<ExtensionSettings> {
    return write({ kind: 'removeWord', word });
  }

  static async resetSettings(): Promise<void> {
    await write({ kind: 'reset' });
  }

  static async getTotal(): Promise<Total> {
    const stored = (await browser.storage.local.get(STORAGE_KEYS.TOTAL))[STORAGE_KEYS.TOTAL] as Partial<Total> | undefined;
    return { count: Number(stored?.count) || 0, since: Number(stored?.since) || Date.now() };
  }

  static addHidden(batch: Batch): Promise<void> {
    return browser.runtime.sendMessage({ type: ADD_HIDDEN, batch });
  }

  static async exportSettings(): Promise<ExportData> {
    return { version: EXTENSION_VERSION, exportDate: Date.now(), settings: await this.getSettings() };
  }

  static async importSettings(data: ExportData): Promise<void> {
    await write({ kind: 'import', data });
  }

  /** Returns a function that stops listening. */
  static addChangeListener(callback: (settings: ExtensionSettings) => void): () => void {
    const listener = (changes: Record<string, browser.Storage.StorageChange>, areaName: string) => {
      const change = changes[STORAGE_KEYS.SETTINGS];
      if (areaName === 'sync' && change) callback(sanitize(change.newValue));
    };
    browser.storage.onChanged.addListener(listener);
    return () => browser.storage.onChanged.removeListener(listener);
  }
}
