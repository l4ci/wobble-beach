import { defineConfig, devices } from '@playwright/test';
import { playwrightPorts } from '../support/playwright-ports';

const { port: PORT, workers } = playwrightPorts('engines');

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
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } } },
    { name: 'webkit', use: devices['Desktop Safari'], testIgnore: /(webrtc|online-app)\.spec/ },
  ],
});
