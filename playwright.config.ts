import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 4173);

export default defineConfig({
  testDir: 'tests/visual',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  webServer: {
    command: 'node tests/visual/serve.mjs',
    port: PORT,
    reuseExistingServer: false,
  },
  use: { baseURL: `http://localhost:${PORT}`, deviceScaleFactor: 1 },
  projects: [
    {
      name: 'desktop',
      grep: /@desktop/,
      use: { viewport: { width: 1280, height: 800 }, hasTouch: false },
    },
    {
      name: 'mobile',
      grep: /@mobile/,
      use: { ...devices['Pixel 5'], deviceScaleFactor: 1 },
    },
  ],
});
