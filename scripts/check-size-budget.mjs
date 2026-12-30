#!/usr/bin/env node
// Reads an existing production build. Each resource is gzipped independently, as on the wire.
import { readFileSync } from 'node:fs';
import { isAbsolute, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/** Load stages in check order: the menu's first paint, then what loads later (vite.config.ts places each lazy chunk). */
export const STAGES = ['menu', 'game-view', 'arenas', 'screen', 'language', 'admin-texts', 'parts'];

/** The account server address in the deployed image (deploy/docker-compose.yml). It adds code to the first load, so the limits hold for this form only (#2973). */
const DEPLOYED_API_ORIGIN = '/api';

function readManifest(dist) {
  const manifest = JSON.parse(readFileSync(resolve(dist, '.vite/first-load.json'), 'utf8'));
  if (manifest.version !== 2 || manifest.production !== true || !Array.isArray(manifest.entries) || !manifest.entries.length
    || typeof manifest.stages !== 'object' || !manifest.stages || !Array.isArray(manifest.unstaged)) {
    throw new Error('Expected a non-empty production first-load manifest; run pnpm build:cloud (without WB_DEBUG_HOOK).');
  }
  if (manifest.apiOrigin !== DEPLOYED_API_ORIGIN) {
    throw new Error(`Not the deployed form: built with VITE_API_ORIGIN=${manifest.apiOrigin ?? ''}, expected VITE_API_ORIGIN=${DEPLOYED_API_ORIGIN}; run pnpm build:cloud.`);
  }
  return manifest;
}

/** `[start, end]` code point pairs of a CSS `unicode-range` value. */
const parseRange = value => value.split(',').map(part => {
  const [start, end = start] = part.trim().replace(/^U\+/i, '').split('-');
  return [parseInt(start, 16), parseInt(end, 16)];
});

/** The text a JS chunk shows, with `\uXXXX` and `\u{X}` escapes resolved. */
const jsText = source => source
  .replace(/\\u\{([0-9a-f]+)\}/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

const CSS_URL = /url\(\s*["']?([^\s"')]+)["']?\s*\)/g;

function measurer(dist) {
  const sizes = new Map(), styles = new Map(), texts = new Map();
  const local = (file, from) => {
    if (typeof file !== 'string' || !file) throw new Error(`Invalid file in ${from}`);
    const rel = relative(resolve(dist), resolve(dist, file));
    if (isAbsolute(file) || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`File outside build: ${file}`);
    return file;
  };
  const gzip = file => {
    if (!sizes.has(file)) sizes.set(file, gzipSync(readFileSync(resolve(dist, file)), { level: 9 }).length);
    return sizes.get(file);
  };
  /**
   * Local resources of a stylesheet. A font face with a `unicode-range` loads only for text it draws: faces of one
   * family are tried last-declared first, so a character goes to the last face whose range covers it.
   */
  const styleOf = file => {
    if (!styles.has(file)) {
      const urls = block => [...block.matchAll(CSS_URL)].map(m => m[1]).filter(u => !/^(?:data:|#)/i.test(u)).map(url => {
        if (/^(?:[a-z]+:|\/\/)/i.test(url)) throw new Error(`Cannot measure external CSS resource: ${url}`);
        return url.startsWith('/') ? url.slice(1) : posix.join(posix.dirname(file), url);
      });
      const faces = [], always = [];
      const rest = readFileSync(resolve(dist, file), 'utf8').replace(/@font-face\s*\{[^}]*\}/g, block => {
        const range = /unicode-range\s*:\s*([^;}]+)/.exec(block)?.[1];
        const family = /font-family\s*:\s*([^;}]+)/.exec(block)?.[1].trim().replace(/^["']|["']$/g, '');
        if (range && family) faces.push({ family, ranges: parseRange(range), files: urls(block) });
        else always.push(...urls(block));
        return '';
      });
      always.push(...urls(rest));
      styles.set(file, { always, faces: faces.reverse() });
    }
    return styles.get(file);
  };
  /** Face files a text needs: per family and character, the first face (last declared) whose range covers it. */
  const facesFor = (faces, text) => {
    const needed = new Set();
    for (const code of new Set([...text].map(ch => ch.codePointAt(0)))) {
      const drawn = new Set();
      for (const face of faces) {
        if (drawn.has(face.family) || !face.ranges.some(([a, b]) => code >= a && code <= b)) continue;
        drawn.add(face.family);
        face.files.forEach(f => needed.add(f));
      }
    }
    return needed;
  };
  const textOf = files => files.map(f => {
    if (!texts.has(f)) texts.set(f, jsText(readFileSync(resolve(dist, local(f, 'language stage')), 'utf8')));
    return texts.get(f);
  }).join('\n');
  /** One row: each listed file once, plus CSS resources; `text` decides which font faces load. */
  const row = (name, list, text = '') => {
    if (typeof name !== 'string' || !Array.isArray(list) || !list.length) throw new Error(`Invalid first-load row: ${name}`);
    const pending = new Set(list.map(f => local(f, name)));
    const files = [];
    for (const file of pending) {
      files.push({ file, gzipBytes: gzip(file) });
      if (!file.endsWith('.css')) continue;
      const { always, faces } = styleOf(file);
      for (const resource of [...always, ...facesFor(faces, text)]) pending.add(local(resource, file));
    }
    files.sort((a, b) => b.gzipBytes - a.gzipBytes || a.file.localeCompare(b.file));
    return { name, gzipBytes: files.reduce((total, f) => total + f.gzipBytes, 0), files };
  };
  return { row, textOf };
}

/** S1 rows, one per document and browser language. Font subsets count for the displayed language's table text only. */
function menuRows(manifest, m) {
  const tables = new Map((manifest.stages.language ?? []).map(r => [r.name, r.files]));
  return manifest.entries.map(entry => {
    if (!tables.has(entry.lang)) throw new Error(`Invalid first-load entry ${entry.name}: no language table ${entry.lang}`);
    return m.row(entry.name, entry.files, m.textOf(tables.get(entry.lang)));
  });
}

export function measureFirstLoads(dist) {
  return menuRows(readManifest(dist), measurer(dist));
}

export function measureStages(dist) {
  const manifest = readManifest(dist), m = measurer(dist);
  const stages = { menu: menuRows(manifest, m) };
  for (const stage of STAGES.slice(1)) {
    const rows = manifest.stages[stage];
    if (!Array.isArray(rows)) throw new Error(`Missing stage ${stage} in first-load manifest`);
    stages[stage] = rows.map(r => m.row(r.name, r.files));
  }
  return { ...stages, unstaged: manifest.unstaged };
}

function readLimits(budgetFile) {
  const budget = JSON.parse(readFileSync(budgetFile, 'utf8'));
  if (budget.version !== 2 || typeof budget.stages !== 'object' || !budget.stages) throw new Error(`Invalid budget in ${budgetFile}: expected version 2 with stages`);
  for (const stage of Object.keys(budget.stages)) if (!STAGES.includes(stage)) throw new Error(`Invalid budget for stage ${stage} in ${budgetFile}: unknown stage`);
  return Object.fromEntries(STAGES.map(stage => {
    const limit = budget.stages[stage]?.gzipBytes;
    if (!Number.isSafeInteger(limit) || limit < 0) throw new Error(`Invalid budget for stage ${stage} in ${budgetFile}`);
    return [stage, limit];
  }));
}

export function checkSizeBudget(dist, budgetFile) {
  const limits = readLimits(budgetFile);
  const measured = measureStages(dist);
  const lines = [], over = [];
  for (const stage of STAGES) {
    lines.push(`${stage}: ${measured[stage].length} rows, limit ${limits[stage]} gzip bytes each`);
    for (const r of measured[stage]) {
      lines.push(`  ${stage} ${r.name}: ${r.gzipBytes} / ${limits[stage]} gzip bytes (${r.files.length} files)`);
      if (r.gzipBytes > limits[stage]) over.push({ stage, r });
    }
  }
  for (const { stage, r } of over) {
    lines.push(`OVER BUDGET: ${stage} ${r.name} by ${r.gzipBytes - limits[stage]} gzip bytes`);
    for (const f of r.files) lines.push(`  ${f.file}: ${f.gzipBytes} gzip bytes`);
  }
  for (const file of measured.unstaged) lines.push(`NO STAGE: ${file} is loaded later but belongs to no load stage (vite.config.ts stageOf)`);
  for (const stage of new Set(over.map(o => o.stage))) {
    lines.push(`To change a limit intentionally, review these sizes and edit stages.${stage}.gzipBytes in ${budgetFile}; commit that budget change.`);
  }
  return { ok: over.length === 0 && measured.unstaged.length === 0, lines };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
    const result = checkSizeBudget(option('--dist', 'dist-cloud'), option('--budget', 'build/first-load-budget.json'));
    console.log(result.lines.join('\n'));
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(`size budget: ${error.message}`);
    process.exitCode = 1;
  }
}
