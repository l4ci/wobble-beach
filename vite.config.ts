import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { target: 'es2022', outDir: 'dist' },
  server: {
    // The signaling server (pnpm -F @wobble/server dev); Caddy does the same in production.
    proxy: { '/api': { target: 'http://127.0.0.1:3000', ws: true, rewrite: path => path.replace(/^\/api/, '') } },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
