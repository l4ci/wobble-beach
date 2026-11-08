#!/usr/bin/env node
// Prints a news entry draft for the newest CHANGELOG section.
// `--write` inserts it before the `/* news:draft-insert */` marker in src/data/news.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftEntry, parseNewestSection, renderEntryTs } from './news-draft-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MARKER = '/* news:draft-insert */';
const entry = draftEntry(parseNewestSection(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')));
const literal = renderEntryTs(entry);

if (!process.argv.includes('--write')) {
  console.log(literal);
} else {
  const file = join(root, 'src/data/news.ts');
  const lines = readFileSync(file, 'utf8').split('\n');
  const at = lines.findIndex((l) => l.includes(MARKER));
  const fail = (msg) => { console.error(`news-draft: ${msg}`); process.exit(1); };
  if (at < 0) fail(`marker ${MARKER} not found in src/data/news.ts`);
  if (lines.some((l) => l.trim() === `id: '${entry.id}',`)) fail(`entry ${entry.id} already exists`);
  lines.splice(at, 0, literal);
  writeFileSync(file, lines.join('\n'));
  console.log(`news-draft: inserted ${entry.id} before the marker. Translate the de block.`);
}
