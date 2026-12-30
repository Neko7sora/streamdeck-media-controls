import { globSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { normalizePath } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';

// Only these suites bind local sockets. The default run includes both projects.
const loopback = [
  'tests/chrome/chrome-{integration,peer-auth,server,transport}.test.mjs',
  'tests/icue/icue-{integration,runtime,server}.test.mjs',
  'tests/integration/streamdeck-websocket.test.mjs',
];

const pluginEntry = new URL('./app/src/plugin/bin/plugin.js', import.meta.url).href;
const root = import.meta.dirname;
// Vite cannot infer files read by a subprocess, CLI, or filesystem scan.
const inputs = new Map(Object.entries({
  'app/src/rendering/control-image.ts': ['app/src/plugin/imgs/actions/*.png'],
  'tests/integration/streamdeck-websocket.test.mjs': [
    'app/src/**/*.ts', 'app/src/plugin/imgs/actions/*.png', 'app/src/plugin/ui/*',
    'scripts/streamdeck-simulator/*.{js,jsx,mjs,html,css,webp,gz}',
  ],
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

export default defineConfig({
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
    projects: [
      { extends: true, test: {
        name: 'offline',
        include: ['tests/**/*.test.mjs'],
        exclude: [...configDefaults.exclude, ...loopback],
      } },
      { extends: true, test: {
        name: 'loopback',
        include: loopback,
        maxConcurrency: Math.min(3, availableParallelism()),
      } },
    ],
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
});
