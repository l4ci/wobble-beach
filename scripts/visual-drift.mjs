#!/usr/bin/env node
// Lists the drifted pixel compares (cluster above 2 pixels, passed) of a compare log, for the round-end renewal batch.
// Usage: node scripts/visual-drift.mjs [LOG|-]   (default: the visual log of the last gate, tests/visual/__out__/gate/visual.log; `-` reads stdin)
//   pnpm exec playwright test tests/visual/compare.spec.ts | pnpm visual:drift -
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { driftSummaryLines, parseDrift } from './gate-lib.mjs';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const arg = process.argv[2] ?? `${root}/tests/visual/__out__/gate/visual.log`;
if (arg !== '-' && !existsSync(arg)) { console.error(`visual-drift: no log at ${arg}`); process.exit(1); }
const drift = parseDrift(readFileSync(arg === '-' ? 0 : arg, 'utf8'));
console.log(drift.length ? driftSummaryLines(drift, Infinity).join('\n') : 'drift: none');
