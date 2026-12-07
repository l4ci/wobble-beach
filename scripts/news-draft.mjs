#!/usr/bin/env node
// Prints a news post draft for the newest CHANGELOG section.
// `--write` inserts its index line before the `/* news:draft-insert */` marker in src/data/news.ts and writes its text
// files src/data/news/<id>.de.json and <id>.en.json (#2089).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftEntry, parseNewestSection, renderEntryFiles } from './news-draft-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MARKER = '/* news:draft-insert */';
const entry = draftEntry(parseNewestSection(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')));
const { index, files } = renderEntryFiles(entry);

if (!process.argv.includes('--write')) {
  console.log(`src/data/news.ts:\n${index}`);
  for (const [name, text] of Object.entries(files)) console.log(`\nsrc/data/news/${name}:\n${text}`);
} else {
  const file = join(root, 'src/data/news.ts');
  const lines = readFileSync(file, 'utf8').split('\n');
  const at = lines.findIndex((l) => l.includes(MARKER));
  const fail = (msg) => { console.error(`news-draft: ${msg}`); process.exit(1); };
  if (at < 0) fail(`marker ${MARKER} not found in src/data/news.ts`);
  if (lines.some((l) => l.includes(`id: '${entry.id}',`)) || Object.keys(files).some((name) => existsSync(join(root, 'src/data/news', name)))) fail(`entry ${entry.id} already exists`);
  lines.splice(at, 0, index);
  writeFileSync(file, lines.join('\n'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'src/data/news', name), text);
  console.log(`news-draft: inserted ${entry.id} before the marker and wrote its text files. Translate src/data/news/${entry.id}.de.json.`);
}
