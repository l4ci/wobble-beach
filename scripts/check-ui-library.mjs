// Strict by default (exit 1 while any obligation is open); --progress summarizes and exits 0.
import { fileURLToPath } from 'node:url';
import { discover } from '../tools/ui-library/discover.ts';
import { scanCandidates } from '../tools/ui-library/scan.ts';
import { evaluateCoverage } from '../tools/ui-library/reconcile.ts';

import { loadCaseCatalog } from '../tools/ui-library/case-declarations.ts';

const { caseDecls, obligations } = await loadCaseCatalog();
const candidates = discover(fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, ''), scanCandidates);
const { gaps, counts } = evaluateCoverage({ candidates, obligations, cases: caseDecls });
const progress = process.argv.includes('--progress');
const byKind = new Map();
for (const g of gaps) byKind.set(g.kind, (byKind.get(g.kind) ?? 0) + 1);
console.log(`discovered   ${counts.discovered}   (module and AST candidates in current source)`);
console.log(`declared     ${counts.declared}   (obligations mapped to existing cases and states)`);
console.log('rendered     0   (not run: needs test:ui-library)');
console.log('verified     0   (not run: needs test:ui-library)');
console.log(`remaining gaps ${gaps.length}   ${[...byKind].map(([k, n]) => `${k}=${n}`).join(' ')}`);
if (!progress) for (const g of gaps) console.log(`${g.kind} ${g.key} ${g.detail}`);
else console.log('progress mode: gaps are not failures here; strict mode (no flag) exits 1 until the catalog maps them.');
process.exit(progress || !gaps.length ? 0 : 1);
