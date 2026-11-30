import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { playwrightPorts } from '../support/playwright-ports';

const { port: PORT, workers } = playwrightPorts('ui-library');

export default defineConfig({
  testDir: '.', testMatch: ['fullscreen.spec.ts', 'charts.spec.ts', 'card-height.spec.ts', 'icon-cosmetics-popups.spec.ts', 'legal.spec.ts', 'icon-ink-comparison.spec.ts', 'icon-adapters.spec.ts', 'icon-set.spec.ts', 'weekly-event.spec.ts', 'catalog.spec.ts', 'coverage.spec.ts', 't3.spec.ts', 'wardrobe-sheet.spec.ts', 't4.spec.ts', 't5.spec.ts', 'presentation.spec.ts', 'sounds.spec.ts', 'interaction-polish.spec.ts', 'quests.spec.ts', 'panel.spec.ts', 'overlay-shell.spec.ts', 'panel-transition.spec.ts', 'scroll-fade.spec.ts', 'quest-lines.spec.ts', 'dropdown.spec.ts', 'shop.spec.ts', 'gold-rarity.spec.ts', 'replays-scroll.spec.ts', 'bindings.spec.ts', 'rating-row-narrow.spec.ts', 'zoom.spec.ts', 'subgrid-fallback.spec.ts', 'save-conflict.spec.ts', 'tournament-rules.spec.ts', 'item-bar.spec.ts'], workers, timeout: 30_000,
  outputDir: '../visual/__out__/ui-library/results', reporter: [['list'], ['../support/keep-failure-reporter.ts', { name: 'ui-library' }]],
  // No trace (#1228): a full trace added about a sixth to the run (catalog.spec.ts, chromium: 76 s to 90 s) and 5 s waits timed out under it.
  use: { baseURL: `http://127.0.0.1:${PORT}`, viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: 'pnpm exec vite --config tools/ui-library/vite.config.ts',
    env: { UI_LIBRARY_TEST: '1', UI_LIBRARY_PORT: String(PORT) },
    url: `http://127.0.0.1:${PORT}/tools/ui-library/index.html`, reuseExistingServer: false,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: { args: ['--mute-audio'] } } },
    // Icon artwork and image decoding are checked in both engines; the sheet must stay portable.
    // The fade is drawn with overlays so it renders the same in WebKit (a mask clips the close X there).
    { name: 'webkit', testMatch: ['icon-cosmetics-popups.spec.ts', 'icon-ink-comparison.spec.ts', 'icon-adapters.spec.ts', 'icon-set.spec.ts', 'scroll-fade.spec.ts', 'dropdown.spec.ts', 'rating-row-narrow.spec.ts', 'save-conflict.spec.ts'], use: { browserName: 'webkit' } },
  ],
});
