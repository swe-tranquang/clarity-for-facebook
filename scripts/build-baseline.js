// Builds another git ref into a temp folder so the performance test can compare against it.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const ref = process.argv[2] || 'main';
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'clarity-baseline-'));

execFileSync('sh', ['-c', 'git archive "$1" | tar -x -C "$2"', 'sh', ref, out], { cwd: root });
fs.symlinkSync(path.join(root, 'node_modules'), path.join(out, 'node_modules'));
// Only the content script is measured, and the old popup needs packages this branch dropped.
fs.rmSync(path.join(out, 'src/popup/components'), { recursive: true });
fs.writeFileSync(path.join(out, 'src/popup/index.tsx'), '');
execFileSync(path.join(root, 'node_modules/.bin/webpack'), ['--mode', 'production'], {
  cwd: out,
  env: { ...process.env, TARGET_BROWSER: 'chrome' },
  stdio: 'ignore',
});
process.stdout.write(path.join(out, 'dist/chrome'));
