import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { sharedAliases } from '../../build/checkout';

// The sim alone, built like production (same minifier), so the browsers run what players would run.
export default defineConfig({
  root: dirname(fileURLToPath(import.meta.url)),
  base: './',
  resolve: { alias: sharedAliases },
  build: {
    target: 'es2022',
    outDir: '../visual/__out__/engines',
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: 'harness.js' } },
  },
});
