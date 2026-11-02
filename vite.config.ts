import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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

export default defineConfig({
  base: './',
  define: { __WB_BUILD__: JSON.stringify(buildId()) },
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
