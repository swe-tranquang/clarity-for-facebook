// Usage: node scripts/pack.mjs [output dir, default builds]
// Builds a temporary copy of the listed source and zips the three store packages and the source for AMO.
import archiver from 'archiver';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] ?? path.join(root, 'builds'));
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const BROWSERS = ['chrome', 'edge', 'firefox'];
const LOCALES = ['de', 'en', 'es', 'fr', 'id', 'ja', 'ko', 'pt_BR', 'th', 'vi', 'zh_CN', 'zh_TW'];
const ICONS = ['icon-16.png', 'icon-32.png', 'icon-48.png', 'icon-128.png', 'icon.svg'];
const messages = LOCALES.map((locale) => `_locales/${locale}/messages.json`);
const icons = ICONS.map((icon) => `icons/${icon}`);

const BUILT = ['manifest.json', 'background.js', 'content.js', 'content.css', 'popup.html', 'popup.js', 'popup.css', 'vendor.js', ...icons, ...messages];

// Both lists name every file on purpose: nothing gets in by being in a folder.
const SRC = [
  'background/background.ts',
  'background/writes.ts',
  'constants/index.ts',
  'constants/labels.ts',
  'content/content.css',
  'content/contentScript.ts',
  'content/detect.ts',
  'content/engine.ts',
  'content/links.ts',
  'content/pages.ts',
  'content/reels.ts',
  'content/text.ts',
  'popup/components/MasterSwitch.tsx',
  'popup/components/MutedWords.tsx',
  'popup/components/Popup.tsx',
  'popup/components/RatingCard.tsx',
  'popup/components/SettingsView.tsx',
  'popup/components/Switch.tsx',
  'popup/filters.ts',
  'popup/i18n.ts',
  'popup/index.tsx',
  'popup/links.ts',
  'popup/popup.html',
  'popup/styles.css',
  'popup/useRating.ts',
  'popup/useTabStats.ts',
  'types/globals.d.ts',
  'types/index.ts',
  'types/settings.types.ts',
  'utils/storage.ts',
  ...icons,
  ...messages,
];

const SOURCE = [
  'LICENSE',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'webpack.config.js',
  'postcss.config.js',
  ...BROWSERS.map((browser) => `manifests/manifest.${browser}.json`),
  ...SRC.map((file) => `src/${file}`),
];

const filesIn = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));

function check(dir, listed, label) {
  const missing = listed.filter((file) => !fs.existsSync(path.join(dir, file)));
  const unlisted = filesIn(dir).filter((file) => !listed.includes(file));
  if (missing.length) throw new Error(`${label}: listed but missing: ${missing.join(', ')}`);
  if (unlisted.length) throw new Error(`${label}: present but not listed in scripts/pack.mjs: ${unlisted.join(', ')}`);
}

// A symlink could put a private file into a package, or write over one outside the output folder.
function assertPlain(base, file) {
  let at = base;
  for (const part of file.split('/')) {
    at = path.join(at, part);
    const stat = fs.lstatSync(at, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) throw new Error(`symlink refused: ${at}`);
  }
  const stat = fs.lstatSync(at, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new Error(`not a regular file: ${at}`);
}

function zip(name, entries) {
  return new Promise((resolve, reject) => {
    const target = path.join(out, name);
    const partial = `${target}.${process.pid}.tmp`;
    const stream = fs.createWriteStream(partial, { flags: 'wx' });
    stream.on('error', reject);
    const archive = archiver('zip', { zlib: { level: 9 } });
    stream.on('close', () => {
      // Replaces whatever has the name by now, without following it.
      fs.renameSync(partial, target);
      resolve(console.log(`${target} (${entries.length} files, ${archive.pointer()} bytes)`));
    });
    archive.on('error', reject);
    archive.on('warning', reject);
    archive.pipe(stream);
    // A fixed date keeps the same input giving the same archive.
    for (const [as, from] of entries) archive.append(fs.readFileSync(from), { name: as, date: new Date('2000-01-01T00:00:00Z') });
    archive.finalize();
  });
}

for (const file of [...SOURCE, 'store/SOURCE_README.md']) assertPlain(root, file);
if (fs.lstatSync(out, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`symlink refused: ${out}`);
for (const name of [...BROWSERS, 'source']) assertPlain(out, `clarity-${name}-v${version}.zip`);
check(path.join(root, 'src'), SRC, 'src');
const readme = path.join(root, 'store/SOURCE_README.md');
const absent = [...SOURCE.map((file) => path.join(root, file)), readme].filter((file) => !fs.existsSync(file));
if (absent.length) throw new Error(`source: listed but missing: ${absent.join(', ')}`);

fs.mkdirSync(out, { recursive: true });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'clarity-pack-'));
try {
  // Built from a copy: the packages then match the source ZIP, and nothing is written into dist/.
  const stage = path.join(temp, 'source');
  for (const file of SOURCE) fs.cpSync(path.join(root, file), path.join(stage, file));
  // The reviewer's own install, so nothing from this machine's node_modules gets into the packages.
  execFileSync('npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: stage, stdio: 'inherit' });
  for (const browser of BROWSERS) {
    const build = path.join(temp, browser);
    execFileSync(process.execPath, [path.join(stage, 'node_modules/webpack-cli/bin/cli.js'), '--mode', 'production', '--output-path', build], {
      cwd: stage,
      env: { ...process.env, TARGET_BROWSER: browser },
      stdio: 'inherit',
    });
    check(build, BUILT, browser);
    for (const file of BUILT) assertPlain(build, file);
    await zip(
      `clarity-${browser}-v${version}.zip`,
      BUILT.map((file) => [file, path.join(build, file)])
    );
  }
  await zip(`clarity-source-v${version}.zip`, [['README.md', readme], ...SOURCE.map((file) => [file, path.join(stage, file)])]);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
