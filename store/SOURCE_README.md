# Clarity for Facebook: building from source

The Firefox package is built with webpack from the TypeScript in `src/`. Production output is minified, not obfuscated.

## Environment

- Node 24 and npm 11 (any OS)
- Dependencies come from the npm registry, pinned by `package-lock.json`

## Build

```bash
npm ci
npm run build:firefox
```

The result is in `dist/firefox/` and matches the submitted package file for file.
