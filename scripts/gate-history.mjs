#!/usr/bin/env node
// Reads the gate history (see scripts/gate-history-file.mjs): runs, red share, wall time, red runs per step and the
// failed tests ranked by count, each marked when it also passed in another run at the same HEAD sha, and the drifted pixel compares (first..last seen).
// Usage: node scripts/gate-history.mjs [--since YYYY-MM-DD] [--json] [--file PATH]
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { aggregateHistory, historyReportLines, parseHistory } from './gate-lib.mjs';
import { historyPath } from './gate-history-file.mjs';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const since = option('--since');
if (args.includes('--since') && !since) { console.error('gate-history: --since needs a date'); process.exit(2); }
const file = option('--file') ?? historyPath(root);
if (!existsSync(file)) { console.error(`gate-history: no history at ${file} yet (the gate writes it after each run)`); process.exit(1); }

const report = aggregateHistory(parseHistory(readFileSync(file, 'utf8')), { since });
if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
else { console.log(`history: ${file}${since ? ` (since ${since})` : ''}`); for (const line of historyReportLines(report)) console.log(line); }
