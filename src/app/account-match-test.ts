import type { Host } from './host';
import type { ProfileService } from './profile-service';
import type { MatchGroup } from './wire/match';
import type { PlaceFrames } from '../sim/replay';
import type { MatchStats } from '../sim/types';
import { selectCareer } from '../game/career';
import { tickGame } from '../game/session';
import { onlineMatchEvidence } from '../game/online-match';

/** What the core contributes to the accounts match port (#2455). */
export interface AccountMatchCore {
  host: Pick<Host, 'app' | 'S' | 'accountCloud'>;
  profiles: Pick<ProfileService, 'recordProfileGame'>;
}

const stats: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };

/**
 * Test-only port for the accounts suite (#2455): drives the real completed-match path (ticket admission, game over, result
 * upload, account sync) through named methods, so `tests/accounts/match-harness.ts` never reads the core. Only that
 * harness imports this module, through its own Vite build (`tests/accounts/vite.config.ts`); no production build carries it.
 * `manual(true)` runs when the harness's input frames take over the clock, so the rAF step adds no unrecorded inputs; `false` gives it back.
 */
export function createAccountMatchTest(core: AccountMatchCore, match: Pick<MatchGroup, 'session' | 'deps' | 'sinks'>, manual: (on: boolean) => void) {
  const { app, S, accountCloud } = core.host;
  const result = () => ({ ...structuredClone(S.stats[S.profile!.id]!), careerGold: S.lastAwards[0]?.careerGold ?? 0 });
  return {
    /** Read-only online tracer evidence: both accounts reached the same standard, unranked first serve. */
    online: () => onlineMatchEvidence(S),
    holdMatch() { S.match.phase = 'paused'; },
    startCareer(opponent: string) {
      manual(true);
      selectCareer(S, opponent);
      match.session.startMatch();
    },
    /** For a match the game's own screens start (a Bonus Run): the harness's input frames drive it, as after `startCareer`. */
    takeClock() { manual(true); },
    /** A ticket is open and its match records inputs, so `playCareer` may play it, whatever started it. */
    careerReady() { return !!S.record?.ticket; },
    /** The rAF step runs again after `playCareer`, so the finished match gets its result board (#2788). */
    showResult() { manual(false); },
    /** Legal inputs through the real game-over/upload path; the server must independently accept the resulting log. */
    async playCareer(frames: readonly PlaceFrames[]) {
      if (!S.record?.ticket) throw new Error('Career match started without a ticket');
      for (const pair of frames) tickGame(app, { rng: match.deps.rng, controls: () => pair, updateDecor() {}, sinks: match.sinks });
      if (S.match.phase !== 'over') throw new Error('Career inputs did not finish the match');
      await accountCloud?.repo.capture();
      return result();
    },
    /** `career`: the career opponent the bot match plays (#1725); none plays an ordinary bot match. */
    async complete(winner: 0 | 1, career: string | null = null) {
      // Each call is a new match (`newGame` advances the identity), so a second call settles too.
      S.mode = 'bot'; S.level = 1; S.setsMode = 1; S.matchVariant = career === null ? null : { kind: 'career', opponent: career }; S.matchIdentity++;
      S.match.score = winner === 0 ? [15, 3] : [3, 15];
      S.match.sets = winner === 0 ? [1, 0] : [0, 1];
      S.match.phase = 'over';
      core.profiles.recordProfileGame(winner, stats);
      await accountCloud?.repo.capture(); // Flush fire-and-forget match persistence under the same storage lock.
      // The summary card's first-win line (#1725), beside the stats.
      return result();
    },
    async menu() { S.match.phase = 'menu'; await accountCloud?.refresh(); },
    refresh() { return accountCloud?.refresh(); },
    /** A conflict is open in the account sync, whether or not the popup may show it yet. */
    conflictOpen() { return !!accountCloud?.view.conflict; },
  };
}
export type AccountMatchTest = ReturnType<typeof createAccountMatchTest>;
