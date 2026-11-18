// The canonical match boundary for the server (#1078): the same deterministic sim and reward rules as the client, with their
// version id. Re-exports only; the code stays in the client's src/profile/canonical-match.ts and src/sim, esbuild bundles it.
export { CANONICAL_VERSION, ECONOMY_VERSION, SIM_VERSION, gameResultOf, matchResultOf, newProfileStats, resimulate, settleSide } from '../../src/profile/canonical-match';
export type { CanonicalOutcome, FinishedMatch, PlayedMatch, SettleContext } from '../../src/profile/canonical-match';
export type { InputLog, ReplayRules } from '../../src/sim/replay';
export type { InputFrame } from '../../src/sim/types';
