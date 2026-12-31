#!/usr/bin/env node
// Writes `<file>.br` next to the text files of a build; Caddy serves it to browsers that accept Brotli (#3169).
// Runs in deploy/Dockerfile.web only: quality 11 is slow, and local and test builds are not served by Caddy.
// Fonts, images and audio are packed formats already.
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

const TEXT = new Set(['.css', '.html', '.js', '.json', '.mjs', '.svg', '.txt', '.webmanifest', '.xml']);
/** Below this size Caddy does not pack either (`encode` minimum_length). */
const MIN_BYTES = 512;

const root = process.argv[2];
if (!root) throw new Error('Usage: node scripts/precompress.mjs <build directory>');

let count = 0, before = 0, after = 0;
for (const name of readdirSync(root, { recursive: true })) {
  const file = join(root, name);
  if (!TEXT.has(extname(file)) || !statSync(file).isFile()) continue;
  const raw = readFileSync(file);
  const packed = raw.length < MIN_BYTES ? null : brotliCompressSync(raw, { params: {
    [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
    [constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
  } });
  // A leftover sidecar of an earlier run would be served in place of the changed file.
  if (!packed || packed.length >= raw.length) { rmSync(`${file}.br`, { force: true }); continue; }
  writeFileSync(`${file}.br`, packed);
  count++; before += raw.length; after += packed.length;
}
console.log(`precompress: ${count} files, ${before} -> ${after} bytes (Brotli)`);
