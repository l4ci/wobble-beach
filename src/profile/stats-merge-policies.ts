import type { ProfileStats } from '../config/types';
import { claimCeiling } from './achievements';
import { mergeLinkJoins } from './stats';

export type StatsMergePolicy<K extends keyof ProfileStats> = 'lww' | {
  kind: 'union' | 'max';
  /** Return the winner's value when the loser adds nothing, so order alone never writes. */
  merge(winner: ProfileStats[K], loser: ProfileStats[K], losingStats: ProfileStats, winningStats: ProfileStats): ProfileStats[K];
};

/** The claims of `loser` above those of `winner`, each as far as the loser's own statistics carry it. */
function grownClaims(winner: ProfileStats, loser: ProfileStats): (readonly [string, number])[] {
  // Inventory claims cannot be checked against this stats-only document: claimCeiling
  // keeps their catalogue cap, while stat-based claims need the loser's own evidence.
  return Object.entries(loser.achClaims ?? {}).map(([id, tier]) => [id, Math.min(tier, claimCeiling(id, loser))] as const)
    .filter(([id, tier]) => tier > (winner.achClaims?.[id] ?? 0));
}

/** Exhaustive: adding a stats field requires choosing its merge policy. No policy pays gold. */
export const STATS_MERGE_POLICIES: { [K in keyof ProfileStats]-?: StatsMergePolicy<K> } = {
  games: 'lww', wins: 'lww', losses: 'lww', points: 'lww', pointsAgainst: 'lww',
  touches: 'lww', smashes: 'lww', faults: 'lww', longestRally: 'lww',
  botWins: 'lww', tournaments: 'lww', tournamentWins: 'lww', seconds: 'lww',
  bestStreak: 'lww', streak: 'lww', botWatchSeconds: 'lww',
  shutouts: 'lww', comebacks: 'lww', turboWins: 'lww', bo3Wins: 'lww',
  cleanWins: 'lww', maxSmashGame: 'lww', secret: 'lww', gold: 'lww', xp: 'lww',
  inviteToken: 'lww', rewardStreak: 'lww', afkReceipts: 'lww', onlineWins: 'lww',
  goldEarned: 'lww', achOwnGold: 'lww', rewardLevel: 'lww', quests: 'lww',
  // A merged receipt prevents another payment; merging never pays gold.
  firstWinGold: { kind: 'max', merge: (winner, loser) => loser === true ? true : winner },
  linkJoins: {
    kind: 'union',
    merge(winner, loser) {
      const merged = mergeLinkJoins(loser, winner), known = new Set(winner);
      return merged.some(hash => !known.has(hash)) ? merged : winner;
    },
  },
  // A step that arrives by a merge pays no first-win gold: only a settled career win pays (#1725).
  careerStep: {
    kind: 'max',
    merge: (winner, loser) => (loser ?? 0) > (winner ?? 0) ? loser : winner,
  },
  runBest: { kind: 'max', merge: (winner, loser) => (loser ?? 0) > (winner ?? 0) ? loser : winner },
  achClaims: {
    kind: 'max',
    merge(winner, _loser, losingStats, winningStats) {
      const grown = grownClaims(winningStats, losingStats);
      return grown.length ? { ...winner, ...Object.fromEntries(grown) } : winner;
    },
  },
  // Follows the claims: an id the loser claimed further brings the loser's entry, or none if it was paid the old amounts.
  achLowFrom: {
    kind: 'union',
    merge(winner, loser, losingStats, winningStats) {
      const ids = grownClaims(winningStats, losingStats).map(([id]) => id).filter(id => winner?.[id] !== loser?.[id]);
      if (!ids.length) return winner;
      const out = { ...winner };
      for (const id of ids) if (loser?.[id] === undefined) delete out[id]; else out[id] = loser[id];
      return Object.keys(out).length ? out : undefined;
    },
  },
};
