import { wire as appWire } from '../../src/app/wiring';
import type { AppCore } from '../../src/app/core';
import type { MatchStats } from '../../src/sim/types';

const stats: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
const harness = ({ host: { S, accountCloud }, profiles: { recordProfileGame } }: AppCore) => ({
  holdMatch() { S.match.phase = 'paused'; },
  /** `career`: the career opponent the bot match plays (#1725); none plays an ordinary bot match. */
  async complete(winner: 0 | 1, career: string | null = null) {
    // Each call is a new match (`newGame` advances the identity), so a second call settles too.
    S.mode = 'bot'; S.level = 1; S.setsMode = 1; S.matchVariant = career === null ? null : { kind: 'career', opponent: career }; S.matchIdentity++;
    S.match.score = winner === 0 ? [15, 3] : [3, 15];
    S.match.sets = winner === 0 ? [1, 0] : [0, 1];
    S.match.phase = 'over';
    recordProfileGame(winner, stats);
    await accountCloud?.repo.capture(); // Flush fire-and-forget match persistence under the same storage lock.
    // The summary card's first-win line (#1725), beside the stats.
    return { ...structuredClone(S.stats[S.profile!.id]!), careerGold: S.lastAwards[0]?.careerGold ?? 0 };
  },
  async menu() { S.match.phase = 'menu'; await accountCloud?.refresh(); },
  refresh() { return accountCloud?.refresh(); },
  /** A conflict is open in the account sync, whether or not the popup may show it yet. */
  conflictOpen() { return !!accountCloud?.view.conflict; },
});
export type AccountMatchTest = ReturnType<typeof harness>;

/**
 * Stands in for `src/app/wiring` in the accounts build (alias in tests/accounts/vite.config.ts): main.ts boots
 * the real app with this `wire`, which publishes the harness on the core bootstrap built, then wires as usual.
 */
export function wire(core: AppCore): ReturnType<typeof appWire> {
  Object.assign(window, { accountMatchTest: harness(core) });
  return appWire(core);
}
