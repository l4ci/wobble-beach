import type { AfkEvidence } from '../net/protocol';
import type { MatchState, Side } from '../sim/types';

export type { AfkEvidence };
export type AfkBasis = 'sets' | 'points' | 'tiebreak';
export type AfkUnscoredReason = 'untouched' | 'simultaneous';
/** The agreed end of an idle match: the real score read at the cutoff tick, and a winner or the reason there is none. Immutable. */
export type AfkOutcome = Readonly<
  | { kind: 'scored'; id: string; winner: Side; basis: AfkBasis; evidence: AfkEvidence }
  | { kind: 'unscored'; id: string; reason: AfkUnscoredReason; evidence: AfkEvidence }
>;
export type ScoredDeparture = Readonly<{ kind: 'departure'; id: string; winner: Side; evidence: AfkEvidence }>;
export type ScoredAfk = Extract<AfkOutcome, { kind: 'scored' }>;

/** What the end screen needs of an agreed AFK end: the winner and score, or why there is none. */
export type AfkEndView = Readonly<
  | { kind: 'scored'; winner: Side; basis: AfkBasis; sets: readonly [number, number]; score: readonly [number, number] }
  | { kind: 'unscored'; reason: AfkUnscoredReason }
>;
export function afkEndView(o: AfkOutcome): AfkEndView {
  return o.kind === 'scored'
    ? { kind: 'scored', winner: o.winner, basis: o.basis, sets: [o.evidence.sets[0], o.evidence.sets[1]], score: [o.evidence.score[0], o.evidence.score[1]] }
    : { kind: 'unscored', reason: o.reason };
}

export function evidenceOf(m: Pick<MatchState, 'sets' | 'score' | 'setScores'>): AfkEvidence {
  return { sets: [m.sets[0], m.sets[1]], score: [m.score[0], m.score[1]], setScores: m.setScores.map(p => [p[0], p[1]]) };
}
const frozen = (e: AfkEvidence): AfkEvidence => Object.freeze({
  sets: Object.freeze([...e.sets]) as unknown as [number, number],
  score: Object.freeze([...e.score]) as unknown as [number, number],
  setScores: Object.freeze(e.setScores.map(p => Object.freeze([...p]))) as unknown as [number, number][],
});
/** No point anywhere: not in the running set, not in a finished one, no set won. A fresh 0-0 set after played sets is not untouched. */
const untouched = (e: AfkEvidence): boolean => e.sets.every(n => n === 0) && e.score.every(n => n === 0) && e.setScores.every(p => p.every(n => n === 0));

/**
 * Won sets decide first, then the points of the running set. Level on both, the side that ran out first loses;
 * both out at the same eligible-time deadline (or nothing played) is no result. `deadlines[side]` = eligible ms at which
 * that side's inactivity reached the limit, null = still active at the proposal.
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

/**
 * The one gate an online match ends through. The first properly agreed terminal is final: a normal result ('over'),
 * a pause result ('pause') or a committed AFK outcome. A normal or pause result beats an AFK proposal still open.
 * Leave and desync call `cancelAfk`. A scored AFK outcome is handed out once (`takeScored`): the seam for the rewards.
 */
export interface OnlineTerminal {
  /** Epoch of the open AFK proposal, null if none. */
  readonly pending: number | null;
  readonly outcome: AfkOutcome | null;
  /** True once any terminal is final. */
  readonly closed: boolean;
  beginAfk(epoch: number): boolean;
  cancelAfk(): void;
  commitAfk(epoch: number, outcome: AfkOutcome): boolean;
  settle(kind: 'over' | 'pause' | 'departure'): boolean;
  takeScored(): ScoredAfk | null;
}
export function createOnlineTerminal(): OnlineTerminal {
  let pending: number | null = null, newest = 0, outcome: AfkOutcome | null = null, closed = false, taken = false;
  return {
    get pending() { return pending; },
    get outcome() { return outcome; },
    get closed() { return closed; },
    beginAfk(epoch) {
      if (closed || epoch < newest || (epoch === newest && pending !== epoch)) return false;
      newest = epoch; pending = epoch; return true;
    },
    cancelAfk() { pending = null; },
    commitAfk(epoch, o) {
      if (closed || pending !== epoch) return false;
      pending = null; closed = true; outcome = o; return true;
    },
    settle() {
      if (closed) return false;
      pending = null; closed = true; return true;
    },
    takeScored() {
      if (taken || outcome?.kind !== 'scored') return null;
      taken = true; return outcome;
    },
  };
}
