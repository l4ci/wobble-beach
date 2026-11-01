import { defineConfig } from 'vitest/config';

// Integration tests need a real Postgres: DATABASE_URL=postgres://... pnpm test:int
export default defineConfig({
  test: { include: ['test/**/*.int.test.ts'], environment: 'node', fileParallelism: false, testTimeout: 20_000 },
});
