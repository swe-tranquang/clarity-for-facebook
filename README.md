# Clarity for Facebook

![Clarity for Facebook: see your friends, not the ads](docs/images/banner.png)

A free browser extension that hides ads, suggested posts, Reels and other clutter on facebook.com, so you see more from your friends.

**[Get it for Chrome](https://chromewebstore.google.com/detail/mokbmgenkjjhhgfckknjfcjekigpmhbm)** · **[Get it for Firefox](https://addons.mozilla.org/en-US/firefox/addon/clarity-for-facebook/)**

On Edge, install it from the Chrome Web Store for now. The Edge Add-ons version is in review. Firefox needs version 140 or later.

- **One switch** turns everything on or off, and every filter has its own
- **Nothing is collected**: no account, no analytics, no server
- **Two permissions**: storage for your settings, and facebook.com

<img src="docs/images/before-after.png" alt="A feed before and after: the sponsored and suggested posts are gone" width="49%"> <img src="docs/images/popup.png" alt="The popup, with one main switch and a switch for each filter" width="49%">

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

Hidden posts stay on the page and can be shown again from the popup. Detection is best effort: Facebook changes its markup often, so some ads can slip through. If one does, please [tell me about it](https://github.com/swe-tranquang/clarity-for-facebook/issues/new/choose).

It works in a desktop browser, not in the Facebook mobile app.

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

## Help out

The most useful thing you can send is an ad that got through: the language you use Facebook in and a screenshot with names covered. The words for "Ad" and "Sponsored" in many languages still need someone to check them on the real site. They are in `src/constants/labels.ts`.

## License

MIT

Not affiliated with Meta. Facebook is a trademark of Meta Platforms, Inc.
