import { defineConfig } from 'vitest/config';
import { sharedAliases, vitestCachePath } from '../../build/checkout';

// Integration tests need a real Postgres: DATABASE_URL=postgres://... pnpm test:int
export default defineConfig({
  resolve: { alias: sharedAliases },
  test: { fsModuleCachePath: vitestCachePath, include: ['test/**/*.int.test.ts'], environment: 'node', fileParallelism: false, testTimeout: 20_000,
    // pnpm test:int:coverage: report only; the floors belong to the unit suite.
    coverage: { provider: 'v8', include: ['src/**/*.ts'], reporter: ['text'], reportOnFailure: true },
  },
});
