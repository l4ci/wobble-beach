#!/usr/bin/env node
// Reads an existing production build. Each resource is gzipped independently, as on the wire.
import { readFileSync } from 'node:fs';
import { isAbsolute, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

export function measureFirstLoads(dist) {
  const manifest = JSON.parse(readFileSync(resolve(dist, '.vite/first-load.json'), 'utf8'));
  if (manifest.version !== 1 || manifest.production !== true || !Array.isArray(manifest.entries) || !manifest.entries.length) {
    throw new Error('Expected a non-empty production first-load manifest; run pnpm build (without WB_DEBUG_HOOK).');
  }
  const sizes = new Map();
  // CSS may request another font subset for a language. Count all referenced local resources as
  // an upper bound, rather than silently budgeting only the two fonts preloaded in the HTML.
  const resources = new Map();
  const cssResources = file => {
    if (!resources.has(file)) {
      const files = [];
      for (const [, url] of readFileSync(resolve(dist, file), 'utf8').matchAll(/url\(\s*["']?([^\s"')]+)["']?\s*\)/g)) {
        if (/^(?:data:|#)/i.test(url)) continue;
        if (/^(?:[a-z]+:|\/\/)/i.test(url)) throw new Error(`Cannot measure external CSS resource: ${url}`);
        files.push(url.startsWith('/') ? url.slice(1) : posix.join(posix.dirname(file), url));
      }
      resources.set(file, files);
    }
    return resources.get(file);
  };
  return manifest.entries.map(entry => {
    if (typeof entry.name !== 'string' || !Array.isArray(entry.files) || !entry.files.length) throw new Error('Invalid first-load entry');
    const pending = new Set(entry.files);
    const files = [];
    for (const file of pending) {
      if (typeof file !== 'string' || !file) throw new Error('Invalid first-load file');
      const path = resolve(dist, file), rel = relative(resolve(dist), path);
      if (isAbsolute(file) || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`File outside build: ${file}`);
      if (!sizes.has(file)) sizes.set(file, gzipSync(readFileSync(path), { level: 9 }).length);
      if (file.endsWith('.css')) for (const resource of cssResources(file)) pending.add(resource);
      files.push({ file, gzipBytes: sizes.get(file) });
    }
    files.sort((a, b) => b.gzipBytes - a.gzipBytes || a.file.localeCompare(b.file));
    return { name: entry.name, gzipBytes: files.reduce((total, f) => total + f.gzipBytes, 0), files };
  });
}

export function checkSizeBudget(dist, budgetFile) {
  const budget = JSON.parse(readFileSync(budgetFile, 'utf8')).gzipBytes;
  if (!Number.isSafeInteger(budget) || budget <= 0) throw new Error(`Invalid gzipBytes budget in ${budgetFile}`);
  const entries = measureFirstLoads(dist);
  const lines = entries.map(e => `${e.name}: ${e.gzipBytes} gzip bytes / ${budget} budget (${e.files.length} files)`);
  const over = entries.filter(e => e.gzipBytes > budget);
  for (const entry of over) {
    lines.push(`OVER BUDGET: ${entry.name} by ${entry.gzipBytes - budget} gzip bytes`);
    for (const f of entry.files) lines.push(`  ${f.file}: ${f.gzipBytes} gzip bytes`);
  }
  if (over.length) lines.push(`To raise the budget intentionally, review these sizes and edit gzipBytes in ${budgetFile}; commit that budget change.`);
  return { ok: over.length === 0, lines };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
    const result = checkSizeBudget(option('--dist', 'dist'), option('--budget', 'build/first-load-budget.json'));
    console.log(result.lines.join('\n'));
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(`size budget: ${error.message}`);
    process.exitCode = 1;
  }
}
