import browser from 'webextension-polyfill';
import { ADD_HIDDEN, StorageService, WRITE_SETTINGS, type Batch, type SettingsWrite } from '@/utils/storage';
import { addHidden, writeSettings } from './writes';

async function showBadge(cleanMode: boolean): Promise<void> {
  await browser.action.setBadgeText({ text: cleanMode ? '' : 'OFF' });
}

// An unreadable store leaves the badge as it is.
const refresh = () =>
  void StorageService.getSettings()
    .then(({ cleanMode }) => showBadge(cleanMode))
    .catch(() => undefined);

browser.runtime.onInstalled.addListener(refresh);
browser.runtime.onStartup.addListener(refresh);
StorageService.addChangeListener(({ cleanMode }) => void showBadge(cleanMode));

browser.runtime.onMessage.addListener((message: unknown) => {
  const { type, change, batch } = (message ?? {}) as { type?: string; change?: SettingsWrite; batch?: Batch };
  if (type === WRITE_SETTINGS && change) return writeSettings(change);
  if (type === ADD_HIDDEN && batch) return addHidden(batch);
  return undefined;
});
