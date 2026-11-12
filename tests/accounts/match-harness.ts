import { S, accountCloud } from '../../src/app/host';
import { recordProfileGame } from '../../src/app/profile-service';
import type { MatchStats } from '../../src/sim/types';

const stats: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
export const accountMatchTest = {
  holdMatch() { S.match.phase = 'paused'; },
  async complete(winner: 0 | 1) {
    S.mode = 'bot'; S.level = 1; S.setsMode = 1;
    S.match.score = winner === 0 ? [15, 3] : [3, 15];
    S.match.sets = winner === 0 ? [1, 0] : [0, 1];
    S.match.phase = 'over';
    recordProfileGame(winner, stats);
    await accountCloud?.repo.capture(); // Flush fire-and-forget match persistence under the same storage lock.
    return structuredClone(S.stats[S.profile!.id]);
  },
  async menu() { S.match.phase = 'menu'; await accountCloud?.refresh(); },
  refresh() { return accountCloud?.refresh(); },
  /** A conflict is open in the account sync, whether or not the popup may show it yet. */
  conflictOpen() { return !!accountCloud?.view.conflict; },
};
Object.assign(window, { accountMatchTest });
