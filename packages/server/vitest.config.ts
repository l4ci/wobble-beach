import { defineConfig } from 'vitest/config';
import { sharedAliases, vitestCachePath } from '../../build/checkout';

export default defineConfig({
  resolve: { alias: sharedAliases },
  test: {
    fsModuleCachePath: vitestCachePath,
    include: ['test/**/*.test.ts'],
    exclude: ['test/**/*.int.test.ts', 'node_modules/**'],
    environment: 'node',
    // pnpm test:coverage: per-directory report, no global gate. Floors sit a few points under the
    // unit-suite baseline: src/*.ts lines 63.3, branches 67.8, statements 60.7, functions 67.0
    // (the pg-* stores are reached only by the integration suite); http and routes 94-99.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: {
        'src/*.ts': { lines: 60, branches: 64, statements: 57, functions: 64 },
        'src/http/**': { lines: 95, branches: 88, statements: 91, functions: 95 },
        'src/routes/**': { lines: 96, branches: 89, statements: 93, functions: 94 },
      },
    },
  },
});
