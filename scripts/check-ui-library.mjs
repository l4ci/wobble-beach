// Strict by default (exit 1 while any obligation is open); --progress summarizes and exits 0.
// The catalog reads its registries from src/ (#1986), so the modules load through Vite's SSR loader like gen-docs.mjs.
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, entries: [] } });
let gaps, counts;
try {
  const load = (p) => server.ssrLoadModule(`/tools/ui-library/${p}`);
  const [{ discover }, { scanCandidates }, { evaluateCoverage }, { loadCaseCatalog }] = await Promise.all(['discover.ts', 'scan.ts', 'reconcile.ts', 'case-declarations.ts'].map(load));
  const { caseDecls, obligations } = await loadCaseCatalog();
  ({ gaps, counts } = evaluateCoverage({ candidates: discover(root, scanCandidates), obligations, cases: caseDecls }));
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
