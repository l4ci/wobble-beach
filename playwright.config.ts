import { defineConfig, devices } from '@playwright/test';
import { playwrightPorts } from './tests/support/playwright-ports';
import { LINUX_FONT_ARGS } from './tests/support/linux-fonts';

const { port: PORT, workers } = playwrightPorts('visual');
// Chromium plays no sound in test runs (#987). WebKit is silenced by tests/support/mute-audio.js, served with every page.
const launchOptions = { args: ['--mute-audio', ...LINUX_FONT_ARGS] };

export default defineConfig({
  testDir: 'tests/visual',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  workers,
  timeout: 60_000,
  // Each config has its own outputDir: Playwright empties it when a run starts, and runs of two suites side by side cleared each other's (#1218).
  outputDir: 'test-results/visual',
  reporter: [['list'], ['./tests/support/keep-failure-reporter.ts', { name: 'visual' }]],
  globalSetup: './tests/support/browser-slots-setup.ts', // machine-wide browser worker limit (#2754)
  webServer: {
    command: 'node tests/visual/serve.mjs',
    env: { PORT: String(PORT) },
    port: PORT,
    reuseExistingServer: false,
  },
  // No trace (#1228): the 199 pixel scenarios run in four projects, and tracing slowed the ui-library suite by about a sixth (see tests/ui-library/playwright.config.ts). A failure keeps the pixel diff instead.
  use: { baseURL: `http://localhost:${PORT}`, deviceScaleFactor: 1 },
  projects: [
    {
      name: 'desktop',
      grep: /@desktop|^(?!.*@mobile)/,   // a title without a mark runs here, otherwise it would run nowhere and nobody would notice
      use: { viewport: { width: 1280, height: 800 }, hasTouch: false, launchOptions },
    },
    {
      name: 'mobile',
      grep: /@mobile/,
      use: { ...devices['Pixel 5'], deviceScaleFactor: 1, launchOptions },
    },
    {
      name: 'webkit',
      grep: /@desktop/,
      use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 }, hasTouch: false, deviceScaleFactor: 1 },
    },
    {
      name: 'webkit-mobile',
      grep: /@mobile/,
      use: { ...devices['iPhone 13'], deviceScaleFactor: 1 },
    },
  ],
});
