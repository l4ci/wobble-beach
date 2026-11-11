import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { languageEntry } from './build/language-entries';
import { defineConfig } from 'vitest/config';

/** Every file under `dir`, sorted by path, so the hash does not depend on directory order. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap(e => (e.isDirectory() ? sourceFiles(join(dir, e.name)) : [join(dir, e.name)]))
    .sort();
}

/** First 12 hex chars of SHA-256 over `src/` and the package version: no `.git` needed, so Docker builds agree with local ones. */
function buildId(): string {
  const hash = createHash('sha256');
  for (const f of sourceFiles('src')) hash.update(f.split('\\').join('/')).update(readFileSync(f));
  hash.update((JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version);
  return hash.digest('hex').slice(0, 12);
}

/** Setzt `%VERSION%` in index.html aus der Datei `VERSION` (Dev und Build). */
function versionPlugin(): Plugin {
  return {
    name: 'wobble-version',
    transformIndexHtml: (html) =>
      html.replaceAll('%VERSION%', readFileSync(new URL('./VERSION', import.meta.url), 'utf8').trim()),
  };
}

/** Emit real nested documents after Vite has resolved the root's relative asset URLs. */
function languageEntriesPlugin(): Plugin {
  return {
    name: 'wobble-language-entries',
    enforce: 'post',
    transformIndexHtml: { order: 'post', handler: html => languageEntry(html, 'de', false) },
    generateBundle(_options, bundle) {
      const entry = bundle['index.html'];
      if (entry?.type !== 'asset' || typeof entry.source !== 'string') return;
      for (const lang of ['de', 'en'] as const) {
        this.emitFile({ type: 'asset', fileName: `${lang}/index.html`, source: languageEntry(entry.source, lang, true) });
      }
    },
  };
}

export default defineConfig({
  base: './',
  define: { __WB_BUILD__: JSON.stringify(buildId()) },
  plugins: [versionPlugin(), languageEntriesPlugin()],
  build: { target: 'es2022', outDir: 'dist' },
  server: {
    // The signaling server (pnpm -F @wobble/server dev); Caddy does the same in production.
    proxy: { '/api': { target: 'http://127.0.0.1:3000', ws: true, rewrite: path => path.replace(/^\/api/, '') } },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // pnpm test:coverage: per-directory report, no global gate. Storage has a floor a few
    // points under the measured baseline (lines 97.4, branches 92.3, statements 93.8, functions 95.3).
    coverage: {
      provider: 'v8',
      include: ['src/storage/**/*.ts', 'src/net/**/*.ts', 'src/sim/**/*.ts', 'src/profile/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: {
        'src/storage/**': { lines: 95, branches: 90, statements: 91, functions: 93 },
      },
    },
  },
});
