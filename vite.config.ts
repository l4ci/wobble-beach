import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Setzt `%VERSION%` in index.html aus der Datei `VERSION` (Dev und Build). */
function versionPlugin(): Plugin {
  return {
    name: 'wobble-version',
    transformIndexHtml: (html) =>
      html.replaceAll('%VERSION%', readFileSync(new URL('./VERSION', import.meta.url), 'utf8').trim()),
  };
}

export default defineConfig({
  base: './',
  plugins: [versionPlugin()],
  build: { target: 'es2022', outDir: 'dist' },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
