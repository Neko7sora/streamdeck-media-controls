import { test } from 'vitest';
import { chromium } from 'playwright';

// Share the browser process within a file. Each case creates its own isolated
// page or context. Extension tests need a fresh persistent profile instead.
export function withChromium(options = {}) {
  // oxlint-disable-next-line no-empty-pattern -- Vitest requires destructuring for fixtures.
  return test.extend('browser', { scope: 'file' }, async ({}, { onCleanup }) => {
    const browser = await chromium.launch(options);
    onCleanup(() => browser.close());
    return browser;
  });
}
