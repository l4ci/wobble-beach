// Pure helpers of the gate runner (scripts/gate.mjs): step selection by changed path, script chain
// expansion and the port plan. No I/O here, so tests/unit/scripts/gate-lib.test.ts can cover them.

/** Every step the gate knows. `check` always runs. */
export const STEPS = ['check', 'visual', 'engines', 'ui-library', 'accounts', 'assets'];

const BROWSER = ['visual', 'engines', 'ui-library', 'accounts'];

/**
 * Path rules, first match wins. A changed file that matches no rule selects every step, so a new
 * directory or an unforeseen file type always gets the full gate. Rules only narrow when the
 * whole changed set is known and harmless for the skipped steps.
 */
export const RULES = [
  // Text only: nothing in a browser reads it. `check` still runs gen:docs --check.
  { name: 'docs', test: p => /^docs\//.test(p) || /^[^/]+\.md$/.test(p) || /^\.rota\//.test(p) || p === 'LICENSE', steps: [] },
  // The server package and its deployment files. test:accounts runs the real server code with the memory store.
  { name: 'server', test: p => /^packages\/server\//.test(p) || /^deploy\//.test(p), steps: ['accounts'] },
  // Unit tests and their fixtures run in `check`.
  { name: 'unit-tests', test: p => /^tests\/(unit|fixtures)\//.test(p), steps: [] },
  // The engine harness alone.
  { name: 'engines', test: p => /^tests\/engines\//.test(p), steps: ['engines'] },
  // The catalog of screens.
  { name: 'ui-library', test: p => /^(tools|tests)\/ui-library\//.test(p), steps: ['ui-library'] },
  // Asset scripts and the asset tests. The part images themselves are rendered in the visual job.
  { name: 'assets', test: p => /^tests\/assets\//.test(p) || /^scripts\/(asset-|check-body-parts|check-head-shapes|item-image-paths)/.test(p), steps: ['assets'] },
  // The simulation, the match loop and the network code move pixels too (frozen clock, online specs in the visual job), so they run engines and visual.
  { name: 'sim', test: p => /^src\/(sim|game|net)\//.test(p), steps: ['engines', 'visual'] },
  // Everything a player sees, and the specs that drive it.
  { name: 'ui', test: p => /^src\/(render|ui|fx|audio|input|app|i18n|styles|config|data|storage|tournament|profile)\//.test(p) || p === 'src/main.ts' || p === 'index.html' || /^public\//.test(p) || /^tests\/(visual|accounts)\//.test(p), steps: BROWSER },
];

/**
 * Steps for a list of changed files (repo-relative, forward slashes).
 * Returns every step when the list is empty or any file matches no rule.
 */
export function selectSteps(files) {
  if (files.length === 0) return { steps: [...STEPS], reason: 'no changed files found: full gate' };
  const picked = new Set(['check']);
  const matched = new Set();
  for (const file of files) {
    const rule = RULES.find(r => r.test(file));
    if (!rule) return { steps: [...STEPS], reason: `unknown path ${file}: full gate` };
    matched.add(rule.name);
    for (const step of rule.steps) picked.add(step);
  }
  return { steps: STEPS.filter(s => picked.has(s)), reason: `paths match: ${[...matched].join(', ')}` };
}

/** Commands of a package script chain (`a && b`). Gate scripts only use `&&`, no quoting around it. */
export function chainOf(script) {
  return script.split(' && ').map(c => c.trim()).filter(Boolean);
}

/** The builds the gate runs once for the whole run (the `:test` ones carry the debug hook the suites load). Chains drop these commands. */
export const SHARED_BUILDS = ['pnpm build', 'pnpm build:cloud', 'pnpm build:test', 'pnpm build:cloud:test'];

/**
 * A script's commands without the shared builds. Fails safe: if the script has no shared build
 * to drop, nothing is dropped and the command list stays exactly the script.
 */
export function withoutSharedBuilds(script) {
  return chainOf(script).filter(c => !SHARED_BUILDS.includes(c));
}

/** Where the gate's hook-free production build goes: not `dist`, which the browser steps serve after `pnpm build:test`. Inside the ignored gate output folder. */
export const PRODUCTION_BUILD_DIR = 'tests/visual/__out__/gate/prod-dist';

/**
 * Like `withoutSharedBuilds`, but the plain production build (`pnpm build`, no debug hook) stays in the chain,
 * written to `PRODUCTION_BUILD_DIR`. The shared test builds are the ones the gate runs once; the production build
 * would otherwise never run in the gate and a hook leak or a production-only build error would pass.
 */
export function withIsolatedProductionBuild(script) {
  return chainOf(script)
    .filter(c => c === 'pnpm build' || !SHARED_BUILDS.includes(c))
    .map(c => (c === 'pnpm build' ? `pnpm build --outDir ${PRODUCTION_BUILD_DIR}` : c));
}

/** Ports a gate run reserves when browser steps run side by side: [offset from the base port, width]. */
export const PORT_BLOCKS = { visual: [0, 5], engines: [5, 5], 'ui-library': [10, 5], accounts: [15, 1], assets: [16, 11] };
export const PORT_SPAN = 27;

/**
 * Environment per step for parallel runs, plus every reserved port, or null when the ports do not
 * fit the allocated block (the caller then runs one step at a time with the suites' own defaults).
 */
export function portPlan(env) {
  const base = Number(env.PORT ?? env.ROTA_PORT_BASE ?? 4173);
  if (!Number.isInteger(base) || base < 1 || base + PORT_SPAN - 1 > 65535) return null;
  if (env.ROTA_PORT_BLOCK !== undefined && !(Number(env.ROTA_PORT_BLOCK) >= PORT_SPAN)) return null;
  const steps = {}, ports = [];
  for (const [step, [offset, width]] of Object.entries(PORT_BLOCKS)) {
    // The asset scripts read ROTA_PORT_BASE (and the next port); the others read PORT.
    steps[step] = step === 'assets' ? { ROTA_PORT_BASE: String(base + offset) } : { PORT: String(base + offset) };
    for (let i = 0; i < width; i++) ports.push(base + offset + i);
  }
  return { base, steps, ports };
}

/** Last lines of a log that carry a test count, for the run summary. */
export function summaryLines(log) {
  const wanted = /^\s*(\d[\d,]* (passed|failed|skipped|flaky|did not run)|Tests +\d|Test Files +\d|ℹ (tests|pass|fail|skipped) \d|Total: \d)/;
  return log.split('\n').filter(l => wanted.test(l)).map(l => l.trim());
}
