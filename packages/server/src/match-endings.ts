import { decideAfk, untouched, type AfkEvidence, type CanonicalOutcome, type Mark } from '@wobble/shared/match';
import type { MatchVoidReason, VerifiedResult } from '@wobble/shared';
import type { StoredTicket } from './match-store';

/**
 * Non-normal endings of an online ticket (#1078, slice 3; maintainer choice 5: the server keeps its own checkpoints and
 * deadlines, so AFK, departure and missing receipts stay rewarded). Pure rules; both stores apply them under the ticket's
 * row lock. Peer claims alone cannot prove elapsed time, so the server's own clock decides three things:
 * - a checkpoint (`tick`, state `checksum`) is stamped with the server time it arrived, and no tick may run ahead of the
 *   time since the ticket was issued (`allowedTicks`);
 * - a seat counts as present at the server time of its last checkpoint or log (`lastSeen`);
 * - an online ticket with a log but no agreement is decided at `dueAt`, never left pending.
 * What the two seats agree on is a prefix of the match: a seat's log re-simulated to the other seat's latest claim (its
 * checkpoint or its own log end) with an equal checksum (`attestationOf`). Equal logs agree in full.
 */

export interface Checkpoint { tick: number; checksum: number; at: number }
/** The state of a verified log after `tick` frames: what a settlement may be made of. */
export type TickFacts = Mark;
/** A seat's verified log of an online ticket. */
export interface SeatEnd {
  /** Server time of the submit. */
  at: number;
  length: number;
  /** End-state checksum (claimed and re-simulated alike). */
  checksum: number;
  /** The log reached a game over on its last frame. */
  finished: boolean;
  /** The state at the end of the log. */
  end: TickFacts;
  /** The longest claim of the other seat that this log reproduced, and the state there; null when none matched. */
  attested: TickFacts | null;
}

/** The state at the end of a re-simulated log (its game-over tick or its last frame). */
export const endFactsOf = (o: CanonicalOutcome): TickFacts => ({
  tick: o.ticks, checksum: o.checksum >>> 0, smashes: [o.state.stats.smashes[0], o.state.stats.smashes[1]], playSeconds: o.state.playSeconds,
  evidence: { sets: [o.state.sets[0], o.state.sets[1]], score: [o.state.score[0], o.state.score[1]], setScores: o.state.setScores.map(p => [p[0], p[1]] as [number, number]) },
  lastActive: [o.activity.lastActive[0], o.activity.lastActive[1]],
});

/** Every bound of the endings in one place; tests override single values through `AppDeps.matches.endings`. */
export interface EndingLimits {
  /** After the last sign of either seat, this long until an undecided ticket is decided: past the client's 60 s reconnect window. */
  graceMs: number;
  /** An undecided ticket is decided at most this long after its first log, however long a seat keeps checkpointing. */
  maxMs: number;
  /** A departure needs the seat that stayed seen at least this long after the leaver's last sign. */
  witnessMs: number;
  /** One receipt: the silent seat's confirmed tick may lie at most this far before the game over (10 s of play). */
  endSlackTicks: number;
  /** The client's AFK expiry (30 s of eligible inactivity) in ticks, and the margin the server allows below it. */
  afkTicks: number;
  afkSlackTicks: number;
  /** Ticks a client may have played: (server ms since issue) × 60 / 1000 × `rateSlack` + `allowanceTicks`. */
  rateSlack: number;
  allowanceTicks: number;
}
export const DEFAULT_ENDINGS: EndingLimits = {
  graceMs: 90_000, maxMs: 600_000, witnessMs: 15_000, endSlackTicks: 600, afkTicks: 1800, afkSlackTicks: 60, rateSlack: 1.05, allowanceTicks: 300,
};

/** The most ticks a real client can have played on this ticket by `now`. */
export const allowedTicks = (t: Pick<StoredTicket, 'issuedAt'>, now: number, lim: EndingLimits): number =>
  Math.floor(Math.max(0, now - t.issuedAt) * 60 / 1000 * lim.rateSlack) + lim.allowanceTicks;

/** Server time of the seat's last checkpoint or log; null when it never showed up. */
export function lastSeen(t: Pick<StoredTicket, 'checkpoints' | 'ends'>, seat: 0 | 1): number | null {
  const times = [t.checkpoints[seat]?.at, t.ends[seat]?.at].filter((n): n is number => n !== undefined);
  return times.length ? Math.max(...times) : null;
}

/** When an undecided online ticket with a log is decided; null while no seat sent a log. */
export function dueAt(t: Pick<StoredTicket, 'checkpoints' | 'ends'>, lim: EndingLimits): number | null {
  const ends = [t.ends[0], t.ends[1]].filter((e): e is SeatEnd => e !== null);
  if (!ends.length) return null;
  const seen = Math.max(...[lastSeen(t, 0), lastSeen(t, 1)].filter((n): n is number => n !== null));
  return Math.min(seen + lim.graceMs, Math.min(...ends.map(e => e.at)) + lim.maxMs);
}

/** The other seat's claims a log of `seat` is re-simulated against: its latest checkpoint and its own log end. */
export function claimsFor(t: Pick<StoredTicket, 'checkpoints' | 'ends'>, seat: 0 | 1): { tick: number; checksum: number }[] {
  const other = seat === 0 ? 1 : 0, cp = t.checkpoints[other], end = t.ends[other];
  return [...(cp ? [{ tick: cp.tick, checksum: cp.checksum }] : []), ...(end ? [{ tick: end.length, checksum: end.checksum }] : [])];
}
/** The longest claim of the other seat that the re-simulated log reproduced. */
export function attestationOf(claims: readonly { tick: number; checksum: number }[], marks: readonly Mark[]): TickFacts | null {
  let best: TickFacts | null = null;
  for (const c of claims) {
    const m = marks.find(k => k.tick === c.tick);
    if (m && m.checksum >>> 0 === c.checksum >>> 0 && (!best || m.tick > best.tick)) best = m;
  }
  return best;
}

/** How an open online ticket closes: a settlement with its result, or void without a result (and without penalty). */
export type Closing = { status: 'settled'; result: VerifiedResult; /** The seat whose log the result was read from. */ from: 0 | 1 } | { status: 'void'; reason: MatchVoidReason };

const resultAt = (t: StoredTicket, f: TickFacts, winner: 0 | 1, extra: Pick<VerifiedResult, 'ending'> & Partial<Pick<VerifiedResult, 'basis'>>): VerifiedResult => ({
  ticketId: t.id, mode: t.mode, version: t.version, winner,
  score: [f.evidence.score[0], f.evidence.score[1]], sets: [f.evidence.sets[0], f.evidence.sets[1]], setScores: f.evidence.setScores.map(p => [p[0], p[1]] as [number, number]),
  smashes: [f.smashes[0], f.smashes[1]], ticks: f.tick, playSeconds: f.playSeconds, checksum: f.checksum >>> 0, ...extra,
});

/**
 * Both seats sent the same unfinished log: it ends in an AFK cutoff or in a leave both clients recorded. The client's AFK
 * rule read from the log in ticks: a side idle for at least the expiry (minus the margin) at the last frame ran out; its
 * deadline is its last intentional frame plus the expiry. Null when no side was idle that long (then the departure rule
 * decides at the deadline).
 */
export function decideAgreedIdle(t: StoredTicket, f: TickFacts, lim: EndingLimits, from: 0 | 1): Closing | null {
  const idle = (s: 0 | 1): number => { const last = f.lastActive[s]; return last === null ? f.tick : f.tick - 1 - last; };
  const out = (s: 0 | 1): boolean => idle(s) >= lim.afkTicks - lim.afkSlackTicks;
  if (!out(0) && !out(1)) return null;
  const deadline = (s: 0 | 1): number | null => (out(s) ? (f.lastActive[s] ?? -1) + lim.afkTicks : null);
  const o = decideAfk(t.id, f.evidence as AfkEvidence, [deadline(0), deadline(1)]);
  return o.kind === 'scored' ? { status: 'settled', result: resultAt(t, f, o.winner, { ending: 'afk', basis: o.basis }), from } : { status: 'void', reason: o.reason };
}

/**
 * Decides an online ticket whose deadline passed. One receipt: a finished log counts as the match when the silent seat
 * confirmed a state at most `endSlackTicks` before its end. Otherwise a departure: the seat seen last wins if it was seen
 * at least `witnessMs` after the other, on the agreed state, provided a point was played there. Anything short of that
 * closes the ticket without a result.
 */
export function decideDue(t: StoredTicket, lim: EndingLimits): Closing {
  const ends = t.ends;
  let agreed: TickFacts | null = null, from: 0 | 1 = 0;
  for (const s of [0, 1] as const) { const a = ends[s]?.attested; if (a && (!agreed || a.tick > agreed.tick)) { agreed = a; from = s; } }
  const fin = ([0, 1] as const).find(s => ends[s]?.finished);
  if (fin !== undefined && t.pending && agreed && agreed.tick >= ends[fin]!.length - lim.endSlackTicks) return { status: 'settled', result: { ...t.pending, ending: 'one-receipt' }, from: fin };
  const seen = [lastSeen(t, 0) ?? -Infinity, lastSeen(t, 1) ?? -Infinity] as const;
  const stayed: 0 | 1 = seen[1] > seen[0] ? 1 : 0, gone = stayed === 0 ? 1 : 0;
  if (seen[stayed] - seen[gone] < lim.witnessMs) return { status: 'void', reason: 'unwitnessed' };
  if (!agreed) return { status: 'void', reason: 'unattested' };
  if (untouched(agreed.evidence)) return { status: 'void', reason: 'untouched' };
  return { status: 'settled', result: resultAt(t, agreed, stayed, { ending: 'departure' }), from };
}

export interface CheckpointInput { tick: number; checksum: number; now: number; serverVersion: string }
export type CheckpointResult = { kind: 'ok' | 'not-found' | 'not-online' | 'unjoined' | 'closed' | 'expired' | 'void' | 'regress' | 'conflict' | 'ahead' | 'past-end' };
/** Decides a checkpoint on the (locked, already due-settled) ticket. `void-now`: the version changed, as on a submit. */
export function checkpointStep(t: StoredTicket, seat: 0 | 1, input: CheckpointInput, lim: EndingLimits): CheckpointResult | { kind: 'void-now' } | { kind: 'write'; checkpoint: Checkpoint } {
  if (t.status === 'void') return { kind: 'void' };
  if (t.status === 'open' && t.version !== input.serverVersion) return { kind: 'void-now' };
  if (t.mode !== 'online') return { kind: 'not-online' };
  if (!t.opponentAccountId) return { kind: 'unjoined' };
  if (t.status !== 'open') return { kind: 'closed' };
  if (t.expiresAt <= input.now) return { kind: 'expired' };
  const prev = t.checkpoints[seat], end = t.ends[seat];
  if (prev && input.tick < prev.tick) return { kind: 'regress' };
  if (prev && input.tick === prev.tick && prev.checksum >>> 0 !== input.checksum >>> 0) return { kind: 'conflict' };
  if (end && input.tick > end.length) return { kind: 'past-end' };
  if (input.tick > allowedTicks(t, input.now, lim)) return { kind: 'ahead' };
  return { kind: 'write', checkpoint: { tick: input.tick, checksum: input.checksum >>> 0, at: input.now } };
}
