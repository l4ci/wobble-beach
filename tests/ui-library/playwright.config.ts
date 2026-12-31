import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { playwrightPorts } from '../support/playwright-ports';
import { LINUX_FONT_ARGS } from '../support/linux-fonts';

const { port: PORT, workers } = playwrightPorts('ui-library');
const outputDir = fileURLToPath(new URL('../visual/__out__/ui-library/results', import.meta.url));

export default defineConfig({
  testDir: '.', testMatch: '*.spec.ts', workers, timeout: 30_000,
  outputDir, reporter: [['list'], ['../support/keep-failure-reporter.ts', { name: 'ui-library' }]],
  globalSetup: '../support/browser-slots-setup.ts', // machine-wide browser worker limit (#2754)
  // No trace (#1228): a full trace added about a sixth to the run (catalog.spec.ts, chromium: 76 s to 90 s) and 5 s waits timed out under it.
  use: { baseURL: `http://127.0.0.1:${PORT}`, viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: 'pnpm exec vite --config tools/ui-library/vite.config.ts',
    // The server log lands in the output folder, which the keep reporter saves when the run fails (#2167).
    env: { UI_LIBRARY_TEST: '1', UI_LIBRARY_PORT: String(PORT), UI_LIBRARY_SERVER_LOG: `${outputDir}/vite-server.log` },
    url: `http://127.0.0.1:${PORT}/tools/ui-library/index.html`, reuseExistingServer: false,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: { args: ['--mute-audio', ...LINUX_FONT_ARGS] } } },
    // Icon artwork and image decoding are checked in both engines; the sheet must stay portable.
    // The fade is drawn with overlays so it renders the same in WebKit (a mask clips the close X there).
    { name: 'webkit', testMatch: ['presentation.spec.ts', 'perf-overlay.spec.ts', 'ball-thumbnails.spec.ts', 'achievement-lines.spec.ts', 'touch-hit-areas.spec.ts', 'menu-sizes.spec.ts', 'team-room.spec.ts', 'feedback-form.spec.ts', 'press-feedback.spec.ts', 'icon-cosmetics-popups.spec.ts', 'icon-ink-comparison.spec.ts', 'icon-adapters.spec.ts', 'icon-set.spec.ts', 'scroll-fade.spec.ts', 'dropdown.spec.ts', 'tab-view.spec.ts', 'rating-row-narrow.spec.ts', 'player-layout.spec.ts', 'save-conflict.spec.ts', 'font-fallback.spec.ts', 'dialog-font.spec.ts', 'ball-sounds.spec.ts'], use: { browserName: 'webkit' } },
  ],
});
