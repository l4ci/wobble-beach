import type { MatchState, Side } from './types';

/** The real score both peers read at the agreed cutoff tick: sets won, points of the running set, points of each finished set. */
export interface AfkEvidence { sets: [number, number]; score: [number, number]; setScores: [number, number][] }
export type AfkBasis = 'sets' | 'points' | 'tiebreak';
export type AfkUnscoredReason = 'untouched' | 'simultaneous';
/** The agreed end of an idle match: the real score read at the cutoff tick, and a winner or the reason there is none. Immutable. */
export type AfkOutcome = Readonly<
  | { kind: 'scored'; id: string; winner: Side; basis: AfkBasis; evidence: AfkEvidence }
  | { kind: 'unscored'; id: string; reason: AfkUnscoredReason; evidence: AfkEvidence }
>;

export function evidenceOf(m: Pick<MatchState, 'sets' | 'score' | 'setScores'>): AfkEvidence {
  return { sets: [m.sets[0], m.sets[1]], score: [m.score[0], m.score[1]], setScores: m.setScores.map(p => [p[0], p[1]]) };
}
const frozen = (e: AfkEvidence): AfkEvidence => Object.freeze({
  sets: Object.freeze([...e.sets]) as unknown as [number, number],
  score: Object.freeze([...e.score]) as unknown as [number, number],
  setScores: Object.freeze(e.setScores.map(p => Object.freeze([...p]))) as unknown as [number, number][],
});
/** No point anywhere: not in the running set, not in a finished one, no set won. A fresh 0-0 set after played sets is not untouched. */
export const untouched = (e: AfkEvidence): boolean => e.sets.every(n => n === 0) && e.score.every(n => n === 0) && e.setScores.every(p => p.every(n => n === 0));

/**
 * Won sets decide first, then the points of the running set. Level on both, the side that ran out first loses;
 * both out at the same deadline (or nothing played) is no result. `deadlines[side]` = the point on one shared axis at which
 * that side's inactivity reached the limit (the client: eligible ms; the server: ticks), null = still active.
 * The client's AFK end and the server's settlement of an agreed idle log (#1078) share this one rule.
 */
export function decideAfk(id: string, evidence: AfkEvidence, deadlines: readonly [number | null, number | null]): AfkOutcome {
  const ev = frozen(evidence);
  if (untouched(ev)) return Object.freeze({ kind: 'unscored', id, reason: 'untouched', evidence: ev });
  const lead = (v: readonly [number, number]): Side | null => (v[0] === v[1] ? null : v[0] > v[1] ? 0 : 1);
  const bySets = lead(ev.sets), byPoints = lead(ev.score);
  if (bySets !== null) return Object.freeze({ kind: 'scored', id, winner: bySets, basis: 'sets', evidence: ev });
  if (byPoints !== null) return Object.freeze({ kind: 'scored', id, winner: byPoints, basis: 'points', evidence: ev });
  const [d0, d1] = deadlines;
  if (d0 !== null && d1 !== null && d0 === d1) return Object.freeze({ kind: 'unscored', id, reason: 'simultaneous', evidence: ev });
  const loser: Side = d1 === null || (d0 !== null && d0 < d1) ? 0 : 1;
  return Object.freeze({ kind: 'scored', id, winner: (1 - loser) as Side, basis: 'tiebreak', evidence: ev });
}
