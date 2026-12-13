import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import base from '../../vite.config';

// Test-only access to the real completed-match path; never included in production builds.
// main.ts imports `./app/wiring`; here that resolves to the harness, which wraps the real `wire`.
export default mergeConfig(base, defineConfig({
  resolve: { alias: [
    { find: /^\.\/app\/wiring$/, replacement: fileURLToPath(new URL('./match-harness.ts', import.meta.url)) },
    { find: /^\.\/wire\/match$/, replacement: fileURLToPath(new URL('./match-harness.ts', import.meta.url)) },
  ] },
  build: { outDir: 'tests/visual/__out__/accounts', emptyOutDir: true },
}));
