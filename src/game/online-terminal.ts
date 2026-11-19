import type { AfkEvidence, AfkOutcome, AfkBasis, AfkUnscoredReason } from '../sim/afk-decision';
import type { Side } from '../sim/types';

// The decision itself lives in the sim layer, so the server's settlement of an agreed idle log uses the same rule (#1078).
export { decideAfk, evidenceOf } from '../sim/afk-decision';
export type { AfkEvidence, AfkOutcome, AfkBasis, AfkUnscoredReason };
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
