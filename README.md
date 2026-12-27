# Clarity for Facebook

A browser extension for Chrome, Edge and Firefox that hides ads, suggestions and other clutter on facebook.com.

Not affiliated with Meta.

<!-- TODO: before/after GIF -->

## What it hides

- Sponsored posts ("Ad" / "Sponsored")
- Suggested posts, including Follow posts on the home feed
- Posts from groups you have not joined, on the home and groups feeds
- People you may know, group suggestions, Reels and Stories, including the Reels links in the top bar
- On the Friends page: suggestions, and friend requests if you ask
- Ads in the Reels viewer; the whole viewer can also be blocked
- Sponsored items in the right column, search and Marketplace (beta)
- Posts containing words you choose
- Optionally, Meta AI shortcuts in the menus
- Optionally, opens outgoing links directly, without Facebook's redirect or `fbclid` (this also skips Facebook's warning page for dangerous links)

Things are hidden before they are drawn. A post that only turns out to be an ad while you are reading it is hidden after you scroll past, so the page does not move under you.

Hidden posts stay on the page and can be shown again from the popup. Detection is best effort: Facebook changes its markup often, so some ads can slip through. If one does, please [open an issue](https://github.com/swe-tranquang/clarity-for-facebook/issues).

## Privacy

Nothing is collected or sent anywhere. Settings are kept in the browser's extension storage, which your browser may sync through your browser account. See [PRIVACY.md](PRIVACY.md).

## Install from source

Requires Node.js 20 or later.

```bash
npm install
npm run build:all
```

- Chrome or Edge: open `chrome://extensions` or `edge://extensions`, turn on Developer mode, choose "Load unpacked" and select `dist/chrome` or `dist/edge`.
- Firefox 140 or later: open `about:debugging#/runtime/this-firefox`, choose "Load Temporary Add-on" and select `dist/firefox/manifest.json`.

## Development

| Command | Does |
|---|---|
| `npm run dev:chrome` | Rebuild on change (also `dev:firefox`, `dev:edge`) |
| `npm run type-check` / `npm run lint` | Static checks |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests against the built extension (run `npm run build:all` first) |
| `npm run test:perf` | Performance compared with `main` |
| `npm run lint:firefox` | `web-ext lint` on the Firefox build |
| `npm run package:all` | Zip the builds into `builds/` |

Labels for each language are in `src/constants/labels.ts`; add one entry to support another language. The detection logic is in `src/content/detect.ts`.

## License

MIT
