import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const steps = [
  ['repository consistency', ['scripts/check-consistency.mjs']],
  ['generated translations', ['scripts/build-locales.mjs', '--check']],
  ...['app/chrome-extension', 'app/src/plugin/ui', 'app/icue-widget/scripts', 'scripts/streamdeck-simulator', 'scripts/website'].flatMap(directory =>
    readdirSync(new URL(`../${directory}/`, import.meta.url))
      .filter(file => /\.m?js$/.test(file)).sort()
      .map(file => [`syntax: ${directory}/${file}`, ['--check', `${directory}/${file}`]])),
  ['syntax: macOS automation', ['--check', 'app/native/macos/media.js']],
  ['syntax: macOS helper', ['--check', 'app/native/macos/media-info.mjs']],
  ['iCUE widget', ['scripts/check-icue.mjs']],
  ['Oxlint', ['node_modules/oxlint/bin/oxlint', '--quiet', 'app/src', 'scripts', 'tests', 'vitest.config.mjs']],
  ['TypeScript', ['node_modules/typescript/bin/tsc', '--noEmit']],
  ['unit tests', ['node_modules/vitest/vitest.mjs', 'run']],
];

for (const [label, args] of steps) {
  console.log(`\n[check:fast] ${label}`);
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', windowsHide: true,
    env: { ...process.env, ICUEWIDGET_NO_UPDATE_CHECK: '1' } });
  if (result.error || result.status !== 0) {
    console.error(`[check:fast] Failed: ${label}`, result.error?.message ?? result.signal ?? '');
    process.exit(result.status || 1);
  }
}
console.log('\n[check:fast] Passed. Native builds, browser E2E and release checks are separate.');
