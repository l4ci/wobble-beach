import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 4174);

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  reporter: 'list',
  webServer: {
    command: 'node tests/visual/serve.mjs',
    cwd: '../..',
    env: { PORT: String(PORT) },
    port: PORT,
    reuseExistingServer: false,
  },
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
});
