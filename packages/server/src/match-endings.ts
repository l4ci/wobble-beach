import { decideAfk, untouched, type AfkEvidence, type CanonicalOutcome, type Mark } from '@wobble/shared/match';
import { MATCH_CHECKPOINT_STRIDE as STRIDE, type MatchVoidReason, type VerifiedResult } from '@wobble/shared';
import { LINK_BYTES } from './match-digest';
import type { StoredTicket } from './match-store';

/**
 * Non-normal endings of an online ticket (#1078, slice 3; maintainer choice 5; rule in
 * `docs/design/2026-11-15-match-result-verification.md`, section 9). Pure rules; both stores apply them under the row lock.
 *
 * The complete log wins (maintainer decision on #1078, 2026-11-19): a finished log settles the match when it agrees with the
 * last state both seats confirmed and the other seat does not object with its own log in time. Without a finished log the
 * last state both seats confirmed decides. A seat confirms by a checkpoint (a 128-bit link of the digest chain over the
 * input log, `matchChain`) or by its own log; the highest state both confirmed alike is kept on the ticket (`mutual`) and
 * only ever raised. Nothing may contradict it. Presence decides nothing; the server clock only says when to decide (`dueAt`)
 * and bounds how far a client can have played (`allowedTicks`).
 */

export interface Checkpoint { tick: number; /** The chain link, 32 hex characters. */ digest: string; at: number }
/** The latest checkpoints of a seat, oldest first; a log arriving later is compared with them. */
export const CHECKPOINT_RING = 32;
/** The highest tick both seats committed the same chain link for. Every stored log reaches it and agrees with it. */
export interface Mutual { tick: number; digest: string }
/** The state of a verified log after `tick` frames: what a settlement may be made of. */
export type TickFacts = Mark;
/** A seat's verified log of an online ticket, kept as facts so later decisions need no re-simulation. */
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
  /** Base64 of the little-endian u32 state checksums after every `STRIDE`-th tick: the checksum a result shows there. */
  trail: string;
  /** Base64 of the chain links (`LINK_BYTES` each) after every `STRIDE`-th tick: what confirmations are compared with. */
  chain: string;
  /** The state after each tick that changed the score (sets, running score, finished sets). */
  events: TickFacts[];
}

/** Every bound of the endings in one place; tests override single values through `AppDeps.matches.endings`. */
export interface EndingLimits {
  /** After the last new sign of either seat (a log, a checkpoint with a new tick), this long until an undecided ticket is decided. */
  graceMs: number;
  /** An undecided ticket is decided at most this long after its first log. */
  maxMs: number;
  /** After a finished log arrives, the other seat has this long to object with its own log; checkpoints do not extend it. */
  objectionMs: number;
  /** The client's AFK expiry (30 s of eligible inactivity) in ticks, and the margin the server allows below it. */
  afkTicks: number;
  afkSlackTicks: number;
  /** Ticks a client may have played: (server ms since issue) × 60 / 1000 × `rateSlack` + `allowanceTicks`. */
  rateSlack: number;
  allowanceTicks: number;
}
export const DEFAULT_ENDINGS: EndingLimits = { graceMs: 90_000, maxMs: 600_000, objectionMs: 90_000, afkTicks: 1800, afkSlackTicks: 60, rateSlack: 1.05, allowanceTicks: 300 };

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

/** A log's chain links, decoded once per step. */
const linksOf = (e: SeatEnd): Buffer => Buffer.from(e.chain, 'base64');
/** The link after `tick` frames (a multiple of `STRIDE`) as wire hex; null past the last whole stride. */
function linkAt(links: Buffer, tick: number): string | null {
  const k = tick / STRIDE;
  if (!Number.isInteger(k) || k < 1 || k * LINK_BYTES > links.length) return null;
  return links.subarray((k - 1) * LINK_BYTES, k * LINK_BYTES).toString('hex');
}
/** Whether a log reaches `tick` and commits there to `digest`. */
const agrees = (e: SeatEnd, links: Buffer, tick: number, digest: string): boolean => tick <= e.length && linkAt(links, tick) === digest;
const higher = (m: Mutual | null, tick: number, digest: string): Mutual => (m && m.tick >= tick ? m : { tick, digest });

/**
 * The facts of a log after `tick` (its end, or a stride tick). The score there is the last score event at or before it;
 * smashes and play time are those of that event (between two points they are not kept).
 */
function factsAt(e: SeatEnd, tick: number): TickFacts {
  if (tick === e.length) return e.end;
  const ev = [...e.events].reverse().find(k => k.tick <= tick);
  const b = Buffer.from(e.trail, 'base64'), i = tick / STRIDE - 1;
  const checksum = (i + 1) * 4 <= b.length ? b.readUInt32LE(i * 4) : 0;
  return ev
    ? { ...ev, tick, checksum }
    : { tick, checksum, evidence: { sets: [0, 0], score: [0, 0], setScores: [] }, smashes: [0, 0], playSeconds: 0, lastActive: [null, null] };
}

/** Server time of the seat's last new sign (a log, or a checkpoint that moved its tick); null when it never showed up. */
export function lastSeen(t: Pick<StoredTicket, 'checkpoints' | 'ends'>, seat: 0 | 1): number | null {
  const times = [t.checkpoints[seat].at(-1)?.at, t.ends[seat]?.at].filter((n): n is number => n !== undefined);
  return times.length ? Math.max(...times) : null;
}
/**
 * When an undecided online ticket with a log is decided; null while no seat sent a log. A finished log: when its objection
 * time ends. Otherwise the last new sign of either seat plus the grace, at most `maxMs` after the first log.
 */
export function dueAt(t: Pick<StoredTicket, 'checkpoints' | 'ends'>, lim: EndingLimits): number | null {
  const ends = [t.ends[0], t.ends[1]].filter((e): e is SeatEnd => e !== null);
  if (!ends.length) return null;
  const fin = ends.find(e => e.finished);
  if (fin) return fin.at + lim.objectionMs;
  const seen = Math.max(...[lastSeen(t, 0), lastSeen(t, 1)].filter((n): n is number => n !== null));
  return Math.min(seen + lim.graceMs, Math.min(...ends.map(e => e.at)) + lim.maxMs);
}

/**
 * Admits a verified log of `seat`, or refuses it (null) when it contradicts the mutual state or its own seat's checkpoints
 * (another link there, or too short to reach them). Admitted, the other seat's confirmations of it raise the mutual state:
 * its log (the chains agree up to their last common link) and its checkpoints, each searched newest first.
 */
export function admitLog(t: StoredTicket, seat: 0 | 1, e: SeatEnd): { mutual: Mutual | null } | null {
  const links = linksOf(e), o = seat === 0 ? 1 : 0, oe = t.ends[o];
  if (t.mutual && !agrees(e, links, t.mutual.tick, t.mutual.digest)) return null;
  if (t.checkpoints[seat].some(c => !agrees(e, links, c.tick, c.digest))) return null;
  let m = t.mutual;
  if (oe) {
    const theirs = linksOf(oe);
    for (let k = Math.min(links.length, theirs.length) / LINK_BYTES; k >= 1; k--) {
      const a = links.subarray((k - 1) * LINK_BYTES, k * LINK_BYTES);
      if (a.equals(theirs.subarray((k - 1) * LINK_BYTES, k * LINK_BYTES))) { m = higher(m, k * STRIDE, a.toString('hex')); break; }
    }
  }
  const c = [...t.checkpoints[o]].reverse().find(k => agrees(e, links, k.tick, k.digest));
  if (c) m = higher(m, c.tick, c.digest);
  return { mutual: m };
}
/** Both seats sent the same log: every link of it is confirmed. */
export function wholeLog(m: Mutual | null, e: SeatEnd): Mutual | null {
  const links = linksOf(e), k = links.length / LINK_BYTES;
  return k >= 1 ? higher(m, k * STRIDE, links.subarray((k - 1) * LINK_BYTES).toString('hex')) : m;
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
 * The finished log of seat `fin` (its verified result) against a silent seat or a shorter unfinished objection: it settles
 * (`one-receipt`) when a mutual state exists, which it agrees with (`admitLog`). Without one it would invent the whole
 * match for the other seat: void.
 */
export function completeWins(t: Pick<StoredTicket, 'mutual'>, fin: 0 | 1, result: VerifiedResult | null): Closing {
  if (!t.mutual || !result) return { status: 'void', reason: 'unattested' };
  return { status: 'settled', result: { ...result, ending: 'one-receipt' }, from: fin };
}

/**
 * Decides an online ticket whose deadline passed. A finished log: its objection time is over, so it wins
 * (`completeWins`). Otherwise the mutual state decides (the end of the same log from both seats, else the mutual tick):
 * won sets, then points of the running set (`departure`). No such state, no point, or a level score: void.
 */
export function decideDue(t: StoredTicket): Closing {
  const fin = ([0, 1] as const).find(s => t.ends[s]?.finished);
  if (fin !== undefined) return completeWins(t, fin, t.pending);
  const from = t.ends[0] ? 0 : 1, e = t.ends[from];
  const same = !!(t.digest0 && t.digest1 && t.digest0.equals(t.digest1));
  const facts = !e ? null : same ? e.end : t.mutual ? factsAt(e, t.mutual.tick) : null;
  if (!facts) return { status: 'void', reason: 'unattested' };
  if (untouched(facts.evidence)) return { status: 'void', reason: 'untouched' };
  const winner = lead(facts.evidence.sets) ?? lead(facts.evidence.score);
  if (winner === null) return { status: 'void', reason: 'undecided' };
  return { status: 'settled', result: resultAt(t, facts, winner, { ending: 'departure' }), from };
}

export interface CheckpointInput { tick: number; digest: string; now: number; serverVersion: string }
export type CheckpointResult = { kind: 'ok' | 'not-found' | 'not-online' | 'unjoined' | 'closed' | 'expired' | 'void' | 'regress' | 'conflict' | 'ahead' | 'past-end' };
/**
 * Decides a checkpoint on the (locked, already version-checked and due-settled) ticket. `repeat`: the seat's latest tick
 * with the same digest, stored already; it is no new sign and moves no deadline. `conflict`: another digest than the
 * seat's latest at that tick, or one that contradicts a stored log or the mutual state; it never enters the ring.
 */
export function checkpointStep(t: StoredTicket, seat: 0 | 1, input: CheckpointInput, lim: EndingLimits): CheckpointResult | { kind: 'repeat' } | { kind: 'write'; checkpoints: Checkpoint[]; mutual: Mutual | null } {
  if (t.status === 'void') return { kind: 'void' };
  if (t.mode !== 'online') return { kind: 'not-online' };
  if (!t.opponentAccountId) return { kind: 'unjoined' };
  if (t.status !== 'open') return { kind: 'closed' };
  if (t.expiresAt <= input.now) return { kind: 'expired' };
  const { tick, digest } = input, o = seat === 0 ? 1 : 0;
  const ring = t.checkpoints[seat], prev = ring.at(-1), own = t.ends[seat], other = t.ends[o];
  if (prev && tick < prev.tick) return { kind: 'regress' };
  if (prev && tick === prev.tick) return prev.digest === digest ? { kind: 'repeat' } : { kind: 'conflict' };
  if (own && tick > own.length) return { kind: 'past-end' };
  if (tick > allowedTicks(t, input.now, lim)) return { kind: 'ahead' };
  if (own && !agrees(own, linksOf(own), tick, digest)) return { kind: 'conflict' };
  const theirs = other && tick <= other.length ? linkAt(linksOf(other), tick) : null;
  if ((theirs !== null && theirs !== digest) || (t.mutual?.tick === tick && t.mutual.digest !== digest)) return { kind: 'conflict' };
  const confirmed = theirs === digest || t.checkpoints[o].some(c => c.tick === tick && c.digest === digest);
  return { kind: 'write', checkpoints: [...ring, { tick, digest, at: input.now }].slice(-CHECKPOINT_RING), mutual: confirmed ? higher(t.mutual, tick, digest) : t.mutual };
}
