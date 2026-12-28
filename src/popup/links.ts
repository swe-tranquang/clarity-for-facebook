import browser from 'webextension-polyfill';

export const SPONSOR_URL = 'https://github.com/sponsors/swe-tranquang';

// Keyed by extension id, which differs per store: no entry means no store page to rate on yet.
const REVIEWS: Record<string, string> = {
  mokbmgenkjjhhgfckknjfcjekigpmhbm: 'https://chromewebstore.google.com/detail/mokbmgenkjjhhgfckknjfcjekigpmhbm/reviews',
};

export const reviewUrl = (): string | undefined => REVIEWS[browser.runtime.id];
