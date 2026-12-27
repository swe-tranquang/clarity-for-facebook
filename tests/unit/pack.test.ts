// @vitest-environment node
import { spawnSync } from 'child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const repo = resolve(__dirname, '../..');
const COPIED = ['src', 'manifests', 'scripts/pack.mjs', 'store/SOURCE_README.md', 'LICENSE', 'package.json', 'package-lock.json', 'tsconfig.json', 'webpack.config.js', 'postcss.config.js'];
let temp: string;
let root: string;

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'clarity-test-'));
  root = join(temp, 'repo');
  for (const file of COPIED) cpSync(join(repo, file), join(root, file), { recursive: true });
  symlinkSync(join(repo, 'node_modules'), join(root, 'node_modules'));
  // Stops the run before anything is installed or built.
  mkdirSync(join(temp, 'bin'));
  writeFileSync(join(temp, 'bin/npm'), '#!/bin/sh\nexit 1\n');
  chmodSync(join(temp, 'bin/npm'), 0o755);
});

afterEach(() => rmSync(temp, { recursive: true, force: true }));

const pack = () =>
  spawnSync(process.execPath, [join(root, 'scripts/pack.mjs'), join(temp, 'out')], {
    env: { ...process.env, PATH: `${join(temp, 'bin')}:${process.env.PATH}` },
    encoding: 'utf8',
  }).stderr;

const linkAway = (file: string) => {
  writeFileSync(join(temp, 'private'), 'secret');
  rmSync(file, { recursive: true, force: true });
  symlinkSync(join(temp, 'private'), file);
};

it.each(['LICENSE', 'store/SOURCE_README.md', 'src/icons/icon.svg'])('refuses a symlink for %s', (file) => {
  linkAway(join(root, file));
  expect(pack()).toContain('symlink');
});

it('refuses a source folder reached through a symlink', () => {
  cpSync(join(root, 'manifests'), join(temp, 'elsewhere'), { recursive: true });
  rmSync(join(root, 'manifests'), { recursive: true });
  symlinkSync(join(temp, 'elsewhere'), join(root, 'manifests'));
  expect(pack()).toContain('symlink');
});

it('refuses to write through a symlink', () => {
  mkdirSync(join(temp, 'out'));
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  linkAway(join(temp, `out/clarity-source-v${version}.zip`));
  expect(pack()).toContain('symlink');
  expect(readFileSync(join(temp, 'private'), 'utf8')).toBe('secret');
});
