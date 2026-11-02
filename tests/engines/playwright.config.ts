import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 4175);
/** The signaling server of webrtc.spec.ts (`pnpm -F @wobble/server dev`, memory store). */
const SIGNAL_PORT = Number(process.env.SIGNAL_PORT ?? 3175);

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  reporter: 'list',
  webServer: [
    {
      command: 'node tests/visual/serve.mjs',
      cwd: '../..',
      env: { PORT: String(PORT) },
      port: PORT,
      reuseExistingServer: false,
    },
    {
      command: 'pnpm -F @wobble/server dev',
      cwd: '../..',
      env: { PORT: String(SIGNAL_PORT), HOST: '127.0.0.1' },
      port: SIGNAL_PORT,
      reuseExistingServer: false,
    },
  ],
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'webkit', use: devices['Desktop Safari'], testIgnore: /(webrtc|online-app)\.spec/ },
  ],
});
