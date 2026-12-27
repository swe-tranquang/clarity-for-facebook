import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { expect, firefox, test } from '@playwright/test';
import { DIST } from './extension';
import { chain, feed, livePost, page as html, sprite } from '../fixtures';

const dist = resolve(DIST, 'firefox');

// Playwright cannot install extensions in Firefox, so the built content script runs with a stubbed API.
test('the Firefox build of the content script filters in Firefox', async () => {
  // A throwaway home: Firefox on macOS cannot start on a machine that never had a profile folder.
  const home = mkdtempSync(resolve(tmpdir(), 'clarity-firefox-'));
  mkdirSync(resolve(home, 'Library/Application Support'), { recursive: true });
  const browser = await firefox.launch({
    headless: true,
    env: { ...(process.env as Record<string, string>), HOME: home, CFFIXED_USER_HOME: home },
  });
  try {
    const page = await browser.newPage();
    const body =
      feed(livePost({ label: 'ad' }) + livePost({ label: 'time' }) + livePost({ label: 'time', follow: 'Follow' })) +
      sprite(chain('ad', 'Ad') + chain('time', '2 h'));
    await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html(body) }));
    await page.goto('https://www.facebook.com/');
    await page.evaluate(() => {
      const event = { addListener: () => {} };
      Object.assign(window, {
        // The polyfill checks chrome.runtime.id before it hands back Firefox's own `browser`.
        chrome: { runtime: { id: 'stub' } },
        browser: {
          runtime: { id: 'stub', onMessage: event },
          storage: { sync: { get: async () => ({}), set: async () => {} }, onChanged: event },
        },
      });
    });
    await page.addStyleTag({ path: `${dist}/content.css` });
    await page.addScriptTag({ path: `${dist}/content.js` });
    await expect(page.locator('#feed > div:nth-child(1)')).toHaveAttribute('data-clarity', '');
    await expect(page.locator('#feed > div:nth-child(3)')).toHaveAttribute('data-clarity', '');
    await expect(page.locator('#feed > div:nth-child(1)')).toBeHidden();
    await expect(page.locator('#feed > div:nth-child(2)')).toBeVisible();
  } finally {
    await browser.close();
    // macOS adds "deny delete" ACLs to the folders it creates in a home.
    if (process.platform === 'darwin') execFileSync('chmod', ['-RN', home]);
    rmSync(home, { recursive: true, force: true });
  }
});
