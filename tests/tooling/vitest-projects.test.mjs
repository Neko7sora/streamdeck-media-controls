import { globSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { expect, test } from 'vitest';
import { createVitest } from 'vitest/node';

// Use Vitest's actual dependency resolver without collecting the tests or
// launching Chromium, the website build, a socket listener, or a second run.
async function selected(mode, source) {
  const runner = await createVitest({ mode, related: source && [source], watch: false, cache: false });
  try {
    const specs = await runner.getRelevantTestSpecifications();
    return specs.map(spec => relative('tests', spec.moduleId).split(sep).join('/')).sort();
  } finally {
    await runner.close();
  }
}

test('the fast and browser suites are disjoint and together cover each test file once', async () => {
  const files = pattern => globSync(pattern, { cwd: 'tests', exclude: ['.generated/**'] })
    .map(file => file.split(sep).join('/')).sort();
  const fast = files('**/*.test.mjs');
  const browser = files('**/*-e2e.mjs');
  expect(await selected('test')).toEqual(fast);
  expect(await selected('e2e')).toEqual(browser);
  expect(await selected('all')).toEqual([...fast, ...browser].sort());
});

test.each([
  ['app/chrome-extension/options.css', ['chrome/chrome-e2e.mjs']],
  ['app/icue-widget/styles/style.css', ['icue/icue-bridge-e2e.mjs', 'icue/icue-e2e.mjs']],
  ['scripts/website/pages/index.astro', ['streamdeck/website-e2e.mjs']],
  ['scripts/build-locales.mjs', ['streamdeck/simulator-e2e.mjs', 'streamdeck/simulator-watch-e2e.mjs']],
  ['scripts/streamdeck-simulator/index.mjs', ['streamdeck/simulator-watch-e2e.mjs']],
  ['scripts/streamdeck-simulator/plus.mesh.gz', ['streamdeck/simulator-e2e.mjs', 'streamdeck/simulator-watch-e2e.mjs']],
  ['app/src/plugin/ui/settings.css', [
    'streamdeck/settings-e2e.mjs', 'streamdeck/simulator-e2e.mjs',
    'streamdeck/simulator-watch-e2e.mjs', 'streamdeck/website-e2e.mjs',
  ]],
])('Vitest selects browser checks for %s', async (source, expected) => {
  expect(await selected('e2e', source)).toEqual(expected);
});
