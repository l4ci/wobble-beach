import { defineConfig, devices } from '@playwright/test';
import { playwrightPorts } from '../support/playwright-ports';

const { port: PORT, workers } = playwrightPorts('engines');
// Playwright prefixes grep subjects with the project and file, so anchor the exact title at the end.
const renderedTimingTest = /(?:^| )260 rendered free flight and local input stay responsive through short ordered bursts$/;

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  workers,
  reporter: 'list',
  webServer: [
    {
      command: 'node tests/visual/serve.mjs',
      cwd: '../..',
      env: { PORT: String(PORT) },
      port: PORT,
      reuseExistingServer: false,
    },
  ],
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'], grepInvert: renderedTimingTest },
    { name: 'webkit', use: devices['Desktop Safari'], testIgnore: /(webrtc|online-app)\.spec/ },
    {
      name: 'chromium-timing',
      use: devices['Desktop Chrome'],
      testMatch: 'online-app.spec.ts',
      grep: renderedTimingTest,
      dependencies: ['chromium', 'webkit'],
      fullyParallel: false,
    },
  ],
});
