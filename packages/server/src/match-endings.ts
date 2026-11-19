import { decideAfk, untouched, type AfkEvidence, type CanonicalOutcome, type Mark } from '@wobble/shared/match';
import { MATCH_CHECKPOINT_STRIDE, type MatchVoidReason, type VerifiedResult } from '@wobble/shared';
import type { StoredTicket } from './match-store';

/**
 * Non-normal endings of an online ticket (#1078, slice 3; maintainer choice 5; rule in
 * `docs/design/2026-11-15-match-result-verification.md`, section 9). Pure rules; both stores apply them under the row lock.
 *
 * The server settles only from facts BOTH seats confirmed. A seat confirms the state after every tick of its own verified
 * log, and the state after the tick of each checkpoint it sent. A tick is mutually confirmed when both seats confirmed the
 * same checksum for it and a stored log reproduces it (that log gives the score). Presence and timing decide nothing; the
 * server clock only says when to decide (`dueAt`) and bounds how far a client can have played (`allowedTicks`).
 */

export interface Checkpoint { tick: number; checksum: number; at: number }
/** The latest checkpoints of a seat, oldest first; each is compared with the stored logs at every decision. */
export const CHECKPOINT_RING = 32;
/** The state of a verified log after `tick` frames: what a settlement may be made of. */
export type TickFacts = Mark;
/** A seat's verified log of an online ticket, kept as facts so later confirmations need no re-simulation. */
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
  /** Base64 of the little-endian u32 checksums after every `MATCH_CHECKPOINT_STRIDE`-th tick. */
  trail: string;
  /** The state after each tick that changed the score (sets, running score, finished sets). */
  events: TickFacts[];
}

/** Every bound of the endings in one place; tests override single values through `AppDeps.matches.endings`. */
export interface EndingLimits {
  /** After the last new sign of either seat (a log, a checkpoint with a new tick), this long until an undecided ticket is decided. */
  graceMs: number;
  /** An undecided ticket is decided at most this long after its first log. */
  maxMs: number;
  /** The client's AFK expiry (30 s of eligible inactivity) in ticks, and the margin the server allows below it. */
  afkTicks: number;
  afkSlackTicks: number;
  /** Ticks a client may have played: (server ms since issue) × 60 / 1000 × `rateSlack` + `allowanceTicks`. */
  rateSlack: number;
  allowanceTicks: number;
}
export const DEFAULT_ENDINGS: EndingLimits = { graceMs: 90_000, maxMs: 600_000, afkTicks: 1800, afkSlackTicks: 60, rateSlack: 1.05, allowanceTicks: 300 };

/** The most ticks a real client can have played on this ticket by `now`. */
export const allowedTicks = (t: Pick<StoredTicket, 'issuedAt'>, now: number, lim: EndingLimits): number =>
  Math.floor(Math.max(0, now - t.issuedAt) * 60 / 1000 * lim.rateSlack) + lim.allowanceTicks;

export const encodeTrail = (sums: readonly number[]): string => {
  const b = Buffer.alloc(sums.length * 4);
  sums.forEach((n, i) => { b.writeUInt32LE(n >>> 0, i * 4); });
  return b.toString('base64');
};
/** The state at the end of a re-simulated log (its game-over tick or its last frame). */
export const endFactsOf = (o: CanonicalOutcome): TickFacts => ({
  tick: o.ticks, checksum: o.checksum >>> 0, smashes: [o.state.stats.smashes[0], o.state.stats.smashes[1]], playSeconds: o.state.playSeconds,
  evidence: { sets: [o.state.sets[0], o.state.sets[1]], score: [o.state.score[0], o.state.score[1]], setScores: o.state.setScores.map(p => [p[0], p[1]] as [number, number]) },
  lastActive: [o.activity.lastActive[0], o.activity.lastActive[1]],
});
/** The checksum a log shows after `tick`: its end, or a trail entry; null where the log keeps none. */
export function checksumAt(e: SeatEnd, tick: number): number | null {
  if (tick === e.length) return e.checksum >>> 0;
  if (tick <= 0 || tick > e.length || tick % MATCH_CHECKPOINT_STRIDE !== 0) return null;
  const b = Buffer.from(e.trail, 'base64'), i = tick / MATCH_CHECKPOINT_STRIDE - 1;
  return (i + 1) * 4 <= b.length ? b.readUInt32LE(i * 4) : null;
}
/**
 * The facts of a log after `tick` (a tick it keeps a checksum for). The score there is the last score event at or before it;
 * smashes and play time are those of that event (between two points they are not kept).
 */
function factsAt(e: SeatEnd, tick: number): TickFacts {
  if (tick === e.length) return e.end;
  const ev = [...e.events].reverse().find(k => k.tick <= tick);
  const checksum = checksumAt(e, tick) ?? 0;
  return ev
    ? { ...ev, tick, checksum }
    : { tick, checksum, evidence: { sets: [0, 0], score: [0, 0], setScores: [] }, smashes: [0, 0], playSeconds: 0, lastActive: [null, null] };
}

/** Server time of the seat's last new sign (a log, or a checkpoint that moved its tick); null when it never showed up. */
export function lastSeen(t: Pick<StoredTicket, 'checkpoints' | 'ends'>, seat: 0 | 1): number | null {
  const times = [t.checkpoints[seat].at(-1)?.at, t.ends[seat]?.at].filter((n): n is number => n !== undefined);
  return times.length ? Math.max(...times) : null;
}
/** When an undecided online ticket with a log is decided; null while no seat sent a log. */
export function dueAt(t: Pick<StoredTicket, 'checkpoints' | 'ends'>, lim: EndingLimits): number | null {
  const ends = [t.ends[0], t.ends[1]].filter((e): e is SeatEnd => e !== null);
  if (!ends.length) return null;
  const seen = Math.max(...[lastSeen(t, 0), lastSeen(t, 1)].filter((n): n is number => n !== null));
  return Math.min(seen + lim.graceMs, Math.min(...ends.map(e => e.at)) + lim.maxMs);
}

const digestOf = (t: StoredTicket, s: 0 | 1): Buffer | null => (s === 0 ? t.digest0 : t.digest1);
/** Whether the other seat confirmed `seat`'s log state after `tick`: the same log, its checkpoint there, or its own log there. */
function confirmedByOther(t: StoredTicket, seat: 0 | 1, tick: number): boolean {
  const e = t.ends[seat], o = seat === 0 ? 1 : 0, oe = t.ends[o];
  if (!e) return false;
  const sum = checksumAt(e, tick);
  if (sum === null) return false;
  const mine = digestOf(t, seat), theirs = digestOf(t, o);
  if (oe && mine && theirs && mine.equals(theirs)) return true;
  if (t.checkpoints[o].some(c => c.tick === tick && c.checksum >>> 0 === sum)) return true;
  return !!oe && checksumAt(oe, tick) === sum;
}
/** The latest mutually confirmed tick and its facts, read from the log of `from`; null when there is none. */
export function mutualState(t: StoredTicket): { from: 0 | 1; facts: TickFacts } | null {
  let best: { from: 0 | 1; facts: TickFacts } | null = null;
  for (const s of [0, 1] as const) {
    const e = t.ends[s], o = s === 0 ? 1 : 0, oe = t.ends[o];
    if (!e) continue;
    const ticks = new Set<number>([e.length, ...t.checkpoints[o].map(c => c.tick)]);
    if (oe) { ticks.add(oe.length); for (let k = MATCH_CHECKPOINT_STRIDE; k <= Math.min(e.length, oe.length); k += MATCH_CHECKPOINT_STRIDE) ticks.add(k); }
    for (const tick of ticks) {
      if (best && tick <= best.facts.tick) continue;
      if (confirmedByOther(t, s, tick)) best = { from: s, facts: factsAt(e, tick) };
    }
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
const lead = (v: readonly [number, number]): 0 | 1 | null => (v[0] === v[1] ? null : v[0] > v[1] ? 0 : 1);

/**
 * Both seats sent the same unfinished log, so all of it is confirmed. The client's AFK rule read from the log in ticks: a
 * side idle for at least the expiry (minus the margin) at the last frame ran out; its deadline is its last intentional
 * frame plus the expiry. Null when no side was idle that long (then the deadline decides from the score).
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
 * Decides an online ticket whose deadline passed. A finished log counts (`one-receipt`) only when the other seat confirmed
 * its final state. Otherwise the latest mutually confirmed state decides: won sets, then points of the running set
 * (`departure`). No such state, no point, or a level score: void.
 */
export function decideDue(t: StoredTicket): Closing {
  const fin = ([0, 1] as const).find(s => t.ends[s]?.finished && confirmedByOther(t, s, t.ends[s]!.length));
  if (fin !== undefined && t.pending) return { status: 'settled', result: { ...t.pending, ending: 'one-receipt' }, from: fin };
  const m = mutualState(t);
  if (!m) return { status: 'void', reason: 'unattested' };
  if (untouched(m.facts.evidence)) return { status: 'void', reason: 'untouched' };
  const winner = lead(m.facts.evidence.sets) ?? lead(m.facts.evidence.score);
  if (winner === null) return { status: 'void', reason: 'undecided' };
  return { status: 'settled', result: resultAt(t, m.facts, winner, { ending: 'departure' }), from: m.from };
}

export interface CheckpointInput { tick: number; checksum: number; now: number; serverVersion: string }
export type CheckpointResult = { kind: 'ok' | 'not-found' | 'not-online' | 'unjoined' | 'closed' | 'expired' | 'void' | 'regress' | 'conflict' | 'ahead' | 'past-end' };
/**
 * Decides a checkpoint on the (locked, already version-checked and due-settled) ticket. `repeat`: the seat's latest tick
 * with the same checksum, stored already; it is no new sign and moves no deadline.
 */
export function checkpointStep(t: StoredTicket, seat: 0 | 1, input: CheckpointInput, lim: EndingLimits): CheckpointResult | { kind: 'repeat' } | { kind: 'write'; checkpoints: Checkpoint[] } {
  if (t.status === 'void') return { kind: 'void' };
  if (t.mode !== 'online') return { kind: 'not-online' };
  if (!t.opponentAccountId) return { kind: 'unjoined' };
  if (t.status !== 'open') return { kind: 'closed' };
  if (t.expiresAt <= input.now) return { kind: 'expired' };
  const ring = t.checkpoints[seat], prev = ring.at(-1), end = t.ends[seat];
  if (prev && input.tick < prev.tick) return { kind: 'regress' };
  if (prev && input.tick === prev.tick) return prev.checksum >>> 0 === input.checksum >>> 0 ? { kind: 'repeat' } : { kind: 'conflict' };
  if (end && input.tick > end.length) return { kind: 'past-end' };
  if (input.tick > allowedTicks(t, input.now, lim)) return { kind: 'ahead' };
  return { kind: 'write', checkpoints: [...ring, { tick: input.tick, checksum: input.checksum >>> 0, at: input.now }].slice(-CHECKPOINT_RING) };
}
