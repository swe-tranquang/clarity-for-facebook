import browser from 'webextension-polyfill';

export const t = (key: string, ...subs: string[]): string => browser.i18n.getMessage(key, subs) || key;
