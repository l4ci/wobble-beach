import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The sim alone, built like production (same minifier), so the browsers run what players would run.
export default defineConfig({
  root: dirname(fileURLToPath(import.meta.url)),
  base: './',
  build: {
    target: 'es2022',
    outDir: '../visual/__out__/engines',
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: 'harness.js' } },
  },
});
