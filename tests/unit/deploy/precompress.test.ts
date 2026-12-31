import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let dir: string;
const run = () => execFileSync(process.execPath, ['scripts/precompress.mjs', dir]);
const text = 'const wobble = "beach";\n'.repeat(100);

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'wobble-precompress-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('precompress (#3169)', () => {
  it('writes a Brotli file next to each text file, also in folders', () => {
    mkdirSync(join(dir, 'assets'));
    const names = ['index.html', 'sitemap.xml', 'assets/app.js', 'assets/app.css', 'assets/flag.svg', 'assets/data.json'];
    for (const name of names) writeFileSync(join(dir, name), text);
    run();
    for (const name of names) expect(brotliDecompressSync(readFileSync(join(dir, `${name}.br`))).toString()).toBe(text);
  });

  it('leaves packed formats, small files and files that do not shrink', () => {
    const names = ['font.woff2', 'image.png', 'image.webp', 'music.ogg', 'music.mp3'];
    for (const name of names) writeFileSync(join(dir, name), text);
    writeFileSync(join(dir, 'small.js'), 'x'.repeat(511));
    writeFileSync(join(dir, 'noise.js'), randomBytes(4096));
    run();
    for (const name of [...names, 'small.js', 'noise.js']) expect(existsSync(join(dir, `${name}.br`)), name).toBe(false);
  });

  it('never keeps the Brotli file of an earlier content, and does not pack a .br file again', () => {
    writeFileSync(join(dir, 'app.js'), text);
    run();
    writeFileSync(join(dir, 'app.js'), 'short');
    run();
    expect(existsSync(join(dir, 'app.js.br'))).toBe(false);
    expect(existsSync(join(dir, 'app.js.br.br'))).toBe(false);
  });

  it('runs in the web image after the build, and Caddy serves the files', () => {
    expect(readFileSync('deploy/Dockerfile.web', 'utf8')).toMatch(/^RUN pnpm build\n(#.*\n)*RUN node scripts\/precompress\.mjs dist$/m);
    expect(readFileSync('deploy/Caddyfile', 'utf8').match(/precompressed br/g)).toHaveLength(2);
  });
});
