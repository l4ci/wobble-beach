import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.', testMatch: ['catalog.spec.ts', 'coverage.spec.ts', 't3.spec.ts', 't4.spec.ts', 't5.spec.ts', 'presentation.spec.ts'], workers: 1, timeout: 30_000,
  outputDir: '../visual/__out__/ui-library/results', reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:57961', viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: 'pnpm exec vite --config tools/ui-library/vite.config.ts',
    env: { UI_LIBRARY_TEST: '1' },
    url: 'http://127.0.0.1:57961/tools/ui-library/index.html', reuseExistingServer: false,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
