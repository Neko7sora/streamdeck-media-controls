import { globSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { normalizePath } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';

// Only these unit suites bind local sockets. The default run includes both unit projects.
const loopback = [
  'tests/chrome/chrome-{integration,peer-auth,server,transport}.test.mjs',
  'tests/icue/icue-{integration,runtime,server}.test.mjs',
  'tests/integration/streamdeck-websocket.test.mjs',
];

const pluginEntry = new URL('./app/src/plugin/bin/plugin.js', import.meta.url).href;
const root = import.meta.dirname;
const inspector = ['app/src/plugin/ui/*', 'app/locales/*.json'];
const panel = [
  ...inspector, 'app/src/plugin/manifest.json', 'app/src/plugin/layouts/*.json',
  'app/src/plugin/imgs/actions/*.png', 'scripts/now-playing-layout.mjs',
  'scripts/streamdeck-simulator/*.{js,jsx,html,css}', 'scripts/streamdeck-simulator/xl.{webp,mesh.gz}',
  'scripts/streamdeck-simulator/{build-ui,deck,demo-tracks,media}.mjs',
];
const simulator = [
  ...panel, 'app/src/**/*.ts', 'scripts/streamdeck-simulator/plus.{webp,mesh.gz}',
  'scripts/build-locales.mjs', 'scripts/streamdeck-simulator/{plugin-session,server}.mjs',
];
const widget = [
  'app/icue-widget/index.html', 'app/icue-widget/scripts/*.js', 'app/icue-widget/styles/*.css',
  'app/icue-widget/resources/icon.svg',
];
// Vite cannot infer files read by a subprocess, CLI, or filesystem scan.
const inputs = new Map(Object.entries({
  'app/src/rendering/control-image.ts': ['app/src/plugin/imgs/actions/*.png'],
  'tests/integration/streamdeck-websocket.test.mjs': simulator,
  'tests/streamdeck/simulator-e2e.mjs': simulator,
  'tests/streamdeck/simulator-watch-e2e.mjs': [
    ...simulator, 'scripts/streamdeck-simulator/{index,demo}.mjs',
  ],
  'tests/streamdeck/settings-e2e.mjs': inspector,
  'tests/streamdeck/website-e2e.mjs': [
    ...panel, 'app/src/{localization,locale-data.generated}.ts', 'app/src/{media,streamdeck}/*.ts',
    'app/src/rendering/{control-display,display-guidelines}.ts', 'app/src/chrome/chrome-identity.ts',
    'scripts/website/*.{astro,css,js,jsx,mjs}', 'scripts/website/pages/**/*.astro', 'scripts/minify.mjs',
  ],
  'tests/chrome/chrome-e2e.mjs': ['app/chrome-extension/**/*.{js,html,css,json,png}', 'app/locales/*.json'],
  'tests/chrome/chrome-frame-e2e.mjs': ['app/chrome-extension/{manifest.json,background.js,bridge-isolated.js,page-main.js}'],
  'tests/icue/icue-e2e.mjs': widget,
  'tests/icue/icue-bridge-e2e.mjs': widget,
  'tests/support/tls-fixture.mjs': ['tests/fixtures/tls/*.pem'],
  'tests/chrome/chrome-native-host.test.mjs': ['scripts/chrome-native-host.mjs'],
  'tests/chrome/chrome-registration.test.mjs': ['scripts/register-chrome-native-host.ps1', 'scripts/chrome-native-host.mjs'],
  'tests/chrome/chrome-security.test.mjs': ['app/chrome-extension/**/*.{js,html,css,json}'],
  'tests/icue/icue-packaging.test.mjs': ['app/icue-widget/**/*.{js,html,css,json,png}'],
  'tests/streamdeck/localization.test.mjs': [
    'app/locales/*.json', 'app/chrome-extension/_locales/*/messages.json',
    'app/src/plugin/ui/settings.html', 'app/chrome-extension/{options,privacy}.html',
  ],
  'tests/streamdeck/xl-mesh.test.mjs': ['scripts/streamdeck-simulator/xl.mesh.gz'],
}).map(([file, patterns]) => [normalizePath(resolve(root, file)), patterns]));

// Keep the fast loop browser-free. Playwright runs in Node so it can load an
// unpacked extension, launch the SDK child, and test the offline file:// build.
const exclude = [...configDefaults.exclude, 'tests/.generated/**'];
const unit = [
  { extends: true, test: {
    name: 'offline',
    include: ['tests/**/*.test.mjs'],
    exclude: [...exclude, ...loopback],
  } },
  { extends: true, test: {
    name: 'loopback',
    include: loopback,
    maxConcurrency: Math.min(3, availableParallelism()),
  } },
];
const e2e = { extends: true, test: {
  name: 'e2e',
  include: ['tests/**/*-e2e.mjs'],
  exclude,
  sequence: { groupOrder: 1 },
  maxWorkers: Math.min(2, availableParallelism()),
} };

export default defineConfig(({ mode }) => ({
  oxc: { decorator: { legacy: true } },
  plugins: [{
    name: 'stream-deck-test-inputs',
    enforce: 'pre',
    transform(code, id) {
      const patterns = inputs.get(id);
      if (!patterns) return;
      for (const file of globSync(patterns, { cwd: root })) this.addWatchFile(resolve(root, file));
      // At runtime the renderer resolves ../imgs relative to the bundled entry.
      if (id.endsWith('/app/src/rendering/control-image.ts')) {
        return code.replaceAll('import.meta.url', JSON.stringify(pluginEntry));
      }
    },
  }],
  test: {
    projects: mode === 'e2e' ? [e2e] : mode === 'all' ? [...unit, e2e] : unit,
    forceRerunTriggers: [...configDefaults.forceRerunTriggers, '**/{package-lock,tsconfig}.json'],
    silent: mode === 'e2e' || mode === 'all' ? 'passed-only' : false,
    testTimeout: 120_000,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    coverage: {
      // V8 precise coverage changes late lexical bindings in the iCUE vm context.
      provider: 'istanbul',
      include: ['app/src/**/*.ts'],
      exclude: ['**/*.generated.ts', '**/*.d.ts'],
      reporter: ['text-summary', 'html', 'lcovonly'],
      reportsDirectory: 'tests/.generated/coverage',
    },
  },
}));
