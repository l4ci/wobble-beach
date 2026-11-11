// Pure helpers of the gate runner (scripts/gate.mjs): script chain expansion and the port plan. No I/O here, so tests/unit/scripts/gate-lib.test.ts can cover them.

/** Every step the gate knows. */
export const STEPS = ['check', 'visual', 'engines', 'ui-library', 'accounts', 'assets'];

/** Commands of a package script chain (`a && b`). Gate scripts only use `&&`, no quoting around it. */
export function chainOf(script) {
  return script.split(' && ').map(c => c.trim()).filter(Boolean);
}

/** The builds the gate runs once for the whole run. Chains drop these commands. */
export const SHARED_BUILDS = ['pnpm build', 'pnpm build:cloud'];

/**
 * A script's commands without the shared builds. Fails safe: if the script has no shared build
 * to drop, nothing is dropped and the command list stays exactly the script.
 */
export function withoutSharedBuilds(script) {
  return chainOf(script).filter(c => !SHARED_BUILDS.includes(c));
}

/** Ports a gate run reserves when browser steps run side by side: [offset from the base port, width]. */
export const PORT_BLOCKS = { visual: [0, 5], engines: [5, 5], 'ui-library': [10, 2], accounts: [12, 1], assets: [13, 2] };
export const PORT_SPAN = 15;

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
