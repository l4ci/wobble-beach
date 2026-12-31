// Strict by default (exit 1 while any obligation is open); --progress summarizes and exits 0.
// The catalog reads its registries from src/ (#1986), so the modules load through Vite's SSR loader like gen-docs.mjs.
// The classification ledger is compared with the executable manifest here, so the small tier sees a missing line (#2102).
import { createModuleServer } from './asset-boot.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
// The manifest loads every case module: the page scaffold is a dev-server virtual module, and a few modules read matchMedia at load.
const SCAFFOLD = 'virtual:ui-library-scaffold';
const scaffoldStub = { name: 'ui-library-scaffold-stub', resolveId: id => id === SCAFFOLD ? `\0${SCAFFOLD}` : undefined, load: id => id === `\0${SCAFFOLD}` ? 'export default ""' : undefined };
globalThis.matchMedia ??= () => ({ matches: false });
const server = await createModuleServer({ root, plugins: [scaffoldStub] });
let gaps, counts;
try {
  const load = (p) => server.ssrLoadModule(`/tools/ui-library/${p}`);
  const [{ discover }, { scanCandidates }, { evaluateCoverage, ledgerGaps, presentationGaps, LEDGER_PATH }, { loadCaseCatalog }, { cases }] = await Promise.all(['discover.ts', 'scan.ts', 'reconcile.ts', 'case-declarations.ts', 'manifest.ts'].map(load));
  const { caseDecls, obligations } = await loadCaseCatalog();
  ({ gaps, counts } = evaluateCoverage({ candidates: discover(root, scanCandidates), obligations, cases: caseDecls }));
  const { soundCoverageGaps } = await load('sound-catalog.ts');
  gaps.push(...soundCoverageGaps());
  gaps.push(...ledgerGaps(cases, readFileSync(`${root}/${LEDGER_PATH}`, 'utf8')));
  gaps.push(...presentationGaps(cases));
} finally {
  await server.close();
}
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
