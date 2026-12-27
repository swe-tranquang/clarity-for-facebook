import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '../..');
export async function serve(build) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
  const server = http.createServer((req, res) => {
    const file = path.join(build, decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(build) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return server;
}

export const messages = (locale) => JSON.parse(fs.readFileSync(path.join(root, 'src/_locales', locale, 'messages.json'), 'utf8'));

export const settings = {
  cleanMode: true,
  revealHidden: false,
  mutedWords: ['giveaway', 'crypto'],
  lastUpdated: 0,
  removeStories: true,
  removeReels: true,
  removeSponsored: true,
  removeSuggested: true,
  removePeopleYouMayKnow: true,
  removeGroupSuggestions: true,
  removeMarketplace: true,
  removeSearchAds: true,
  removeRightColumnAds: true,
  removeUnjoinedGroups: true,
  removeFriendRequests: false,
  blockReelsPage: false,
  hideMetaAI: false,
  cleanLinks: false,
};
export const stats = {
  counts: { removeSponsored: 7, removeSuggested: 4, removeReels: 2, mutedWord: 1 },
  total: 14,
  feedFound: true,
  allTime: 1284,
  since: Date.UTC(2026, 10, 3, 12),
  languageSupported: true,
};

// `flags` lets a caller break storage or slow the page down.
export function stub({ strings, settings, stats, flags }) {
  const store = { clarity_settings: settings };
  const listeners = new Set();
  globalThis.__flags = flags;
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const write = async (change) => {
    await wait(flags.writeDelay ?? 0);
    if (flags.failWrites) throw new Error('write failed');
    const now = store.clarity_settings;
    const words = now.mutedWords.filter((word) => word !== change.word);
    const next = {
      update: () => ({ ...now, ...change.patch }),
      addWord: () => ({ ...now, mutedWords: [...words, change.word] }),
      removeWord: () => ({ ...now, mutedWords: words }),
      import: () => ({ ...settings, ...change.data.settings }),
      reset: () => settings,
    }[change.kind]();
    store.clarity_settings = next;
    listeners.forEach((listener) => listener({ clarity_settings: { newValue: next } }, 'sync'));
    return next;
  };
  const api = {
    runtime: { id: 'stub', getManifest: () => ({ version: '1.1.0' }), getURL: (p) => '/' + p, sendMessage: (message) => write(message.change) },
    i18n: {
      getMessage: (key, subs) => (strings[key]?.message ?? '').replace(/\$(\d)/g, (_, n) => [].concat(subs ?? [])[n - 1] ?? ''),
    },
    storage: {
      sync: {
        get: async (key) => {
          if (flags.failReads) throw new Error('read failed');
          return { [key]: store[key] };
        },
      },
      onChanged: { addListener: (l) => listeners.add(l), removeListener: (l) => listeners.delete(l) },
    },
    tabs: {
      query: async () => [{ id: 1 }],
      sendMessage: async () => {
        await wait(flags.statsDelay ?? 0);
        if (!stats) throw new Error('Could not establish connection');
        return stats;
      },
      create: async () => ({}),
    },
  };
  globalThis.browser = api;
  globalThis.chrome = api;
}
