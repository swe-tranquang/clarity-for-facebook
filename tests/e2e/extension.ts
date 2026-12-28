import { resolve } from 'node:path';
import { chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { page as html } from '../fixtures';

// DIST points the tests at a build made elsewhere.
export const DIST = resolve(__dirname, '../..', process.env.DIST ?? 'dist');
export const BUILD = resolve(DIST, 'chrome');

export interface Harness {
  context: BrowserContext;
  page: Page;
  worker: Worker | null;
  settings(value: Record<string, unknown>): Promise<void>;
  /** What the popup is told. */
  counts(): Promise<Record<string, number>>;
  close(): Promise<void>;
}

/** Loads the built extension and serves a fake facebook.com; nothing reaches the network. */
export async function launch(body = '', extension: string | null = BUILD, path = '/'): Promise<Harness> {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [
      '--mute-audio',
      ...(extension ? [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] : []),
    ],
  });
  await context.route(/^https?:/, (route) =>
    new URL(route.request().url()).hostname === 'www.facebook.com'
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html(body) })
      : route.abort()
  );
  const worker = extension ? context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')) : null;
  const page = await context.newPage();
  await page.goto(`https://www.facebook.com${path}`);
  return {
    context,
    page,
    worker,
    settings: async (value) => {
      await worker!.evaluate(
        (next) => (globalThis as any).chrome.storage.sync.set({ clarity_settings: next }), // eslint-disable-line @typescript-eslint/no-explicit-any
        value
      );
    },
    counts: () =>
      worker!.evaluate(async () => {
        const { tabs } = (globalThis as any).chrome; // eslint-disable-line @typescript-eslint/no-explicit-any
        const [tab] = await tabs.query({ url: '*://www.facebook.com/*' });
        return (await tabs.sendMessage(tab.id, { type: 'GET_STATS' })).counts;
      }),
    close: () => context.close(),
  };
}
