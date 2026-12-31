import { decideAfk, speedFactor, untouched, type AfkEvidence, type CanonicalOutcome, type Mark } from '@wobble/shared/match';
import { MATCH_CHECKPOINT_STRIDE as STRIDE, type MatchVoidReason, type VerifiedResult, MATCH_TICKET_TTL_MS } from '@wobble/shared';
import { LINK_BYTES } from './match-digest';
import type { StoredTicket } from './match-store';

/**
 * Non-normal endings of an online ticket (#1078, slice 3; maintainer choice 5). The rule is the approved design of section 9
 * of `docs/design/2026-11-15-match-result-verification.md`: the decision table R0 to R8 (9.4), the evidence model (9.2) and
 * the bounds (9.7). Pure rules; both stores apply them under the row lock.
 *
 * Evidence: each seat commits to its input log by checkpoints (128-bit links of the digest chain, `matchChain`) and by its
 * log. The highest link both committed alike is `mutual` and only rises; different links at one tick are a divergence,
 * stored, never refused. A commitment that contradicts the seat's own earlier ones or `mutual` is refused unstored. Presence
 * (`seen`) and receipt markers (`received`) are server times; presence alone never wins.
 */

export interface Checkpoint { tick: number; /** The chain link, 32 hex characters. */ digest: string; at: number }
/** The latest checkpoints of a seat, oldest first; a log arriving later is compared with them. */
export const CHECKPOINT_RING = 32;
/** The highest tick both seats committed the same chain link for. Every stored log reaches it and agrees with it. */
export interface Mutual { tick: number; digest: string }
/** The lowest stride tick at which the seats committed different links; `at`: when first seen; `firstSeat`: who committed there first. */
export interface Diverged { tick: number; at: number; firstSeat: 0 | 1 }
/**
 * A log that arrived and is being digested and re-simulated: it holds R3 to R5 against its seat (design 9.2, rule 10). One per
 * request (`id`, the request's receipt), cleared only by that request, never refreshed; at most `MARKERS_PER_SEAT` per seat.
 */
export interface Marker { id: string; at: number; length: number }
export const MARKERS_PER_SEAT = 8;
/** What closed an online ticket, for slice 4 to count per account and per pair of accounts (design 9.2, rule 12). */
export interface ClosingRecord {
  /** The rule of the decision table (0 to 7). */
  rule: number;
  /** The finished log's ticks past the mutual state; null without a finished log or a mutual state. */
  tail: number | null;
  seen: [number | null, number | null];
  /** The seat the other outlasted (R4, R5); null otherwise. */
  outlasted: 0 | 1 | null;
  diverged: Diverged | null;
}
/** The state of a verified log after `tick` frames: what a settlement may be made of. */
export type TickFacts = Mark & { /** The longest rally up to there (#2937); only the end of a log verified since has it. */ longest?: number };
/** A seat's verified log of an online ticket, kept as facts so later decisions need no re-simulation. */
export interface SeatEnd {
  /** Server time of the log's receipt marker. */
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

/** Every timer and bound of the endings in one place (design 9.7); tests override single values through `AppDeps.matches.endings`. */
export interface EndingLimits {
  /** After a finished log's receipt, the other seat has this long to object; checkpoints do not extend it. Also the divergence window (R6). */
  objectionMs: number;
  /** A seat is outlasted when the other seat's last request is this much later than its own. */
  silenceMs: number;
  /** A receipt marker younger than this holds R3 to R5 against its seat. */
  pendingMaxMs: number;
  /** An undecided ticket is void this long after its first log, marker or divergence (R7); nothing extends it. */
  decideMaxMs: number;
  /** The most ticks of a finished log past the mutual state that R3 lets win against a live seat. */
  maxTailTicks: number;
  /** The client's AFK expiry (30 s of eligible inactivity, `AFK_EXPIRE_MS`) and the margin the server allows below it, read in ticks at the ticket's rate. */
  afkMs: number;
  afkSlackMs: number;
  /** Ticks a client may have played: (server ms since the join) × `tickHz` / 1000 × `rateSlack` + `allowanceTicks`. */
  rateSlack: number;
  allowanceTicks: number;
  /**
   * The suspicious-pair rule (#1339, `ending-counts.ts`): an account is suspicious in a pair once at least `suspectMin` of the
   * pair's ranked suspect results count against it (its one-receipt wins, its departures) and they make up at least
   * `suspectShare` of the pair's ranked results. A ranked result whose winner is suspicious changes no Elo. With 8 and 0.6 no
   * account of an honest pair whose endings are up to one in five suspect ever trips it (AC-3, `test/ending-counts.test.ts`).
   */
  suspectMin: number;
  suspectShare: number;
  /** The offline time budget of a profile (`offline-budget.ts`): how many devices it fits, and how far back its matches are read. */
  profileDevices: number;
  budgetLookbackMs: number;
}
export const DEFAULT_ENDINGS: EndingLimits = {
  objectionMs: 90_000, silenceMs: 90_000, pendingMaxMs: 30_000, decideMaxMs: 600_000, maxTailTicks: 240,
  afkMs: 30_000, afkSlackMs: 1_000, rateSlack: 1.05, allowanceTicks: 300, suspectMin: 8, suspectShare: 0.6,
  profileDevices: 2, budgetLookbackMs: MATCH_TICKET_TTL_MS,
};

/** Ticks per second of the ticket's match: 60 × the rules' speed (turbo 1.25, custom 0.75 to 1.5). */
export const tickHz = (rules: StoredTicket['rules']): number => 60 * speedFactor(rules);
/**
 * When the server saw the ticket's match start: an online ticket at its join (else its issue), a local one at its start mark
 * (#2706, `startMarkStep`). Null: a local ticket never marked, whose match the server never saw start.
 */
export const matchStartOf = (t: Pick<StoredTicket, 'mode' | 'issuedAt' | 'joinedAt' | 'startedAt'>): number | null =>
  t.mode === 'online' ? t.joinedAt ?? t.issuedAt : t.startedAt;
/**
 * The most ticks a real client can have played on this ticket by `now`, counted from the match start (`matchStartOf`). None
 * without a start: a local log of an unmarked ticket is always too fast, so skipping the mark forfeits the result (#2706).
 */
export const allowedTicks = (t: Pick<StoredTicket, 'mode' | 'issuedAt' | 'joinedAt' | 'startedAt' | 'rules'>, now: number, lim: EndingLimits): number => {
  const from = matchStartOf(t);
  return from === null ? 0 : Math.floor(Math.max(0, now - from) * tickHz(t.rules) / 1000 * lim.rateSlack) + lim.allowanceTicks;
};

export const encodeTrail = (sums: readonly number[]): string => {
  const b = Buffer.alloc(sums.length * 4);
  sums.forEach((n, i) => { b.writeUInt32LE(n >>> 0, i * 4); });
  return b.toString('base64');
};
/** The state at the end of a re-simulated log (its game-over tick or its last frame). */
export const endFactsOf = (o: CanonicalOutcome): TickFacts => ({
  tick: o.ticks, checksum: o.checksum >>> 0, smashes: [o.state.stats.smashes[0], o.state.stats.smashes[1]], longest: o.state.stats.longest, playSeconds: o.state.playSeconds,
  evidence: { sets: [o.state.sets[0], o.state.sets[1]], score: [o.state.score[0], o.state.score[1]], setScores: o.state.setScores.map(p => [p[0], p[1]] as [number, number]) },
  lastActive: [o.activity.lastActive[0], o.activity.lastActive[1]],
});

const otherOf = (s: 0 | 1): 0 | 1 => (s === 0 ? 1 : 0);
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
/** The lowest divergent tick; the window runs from the first divergence seen. */
const diverge = (d: Diverged | null, tick: number, at: number, firstSeat: 0 | 1): Diverged =>
  (!d ? { tick, at, firstSeat } : tick < d.tick ? { tick, at: Math.min(d.at, at), firstSeat } : d);

/** Whether the ticket holds evidence now: a stored log, a receipt marker or a divergence. */
export const holdsEvidence = (t: Pick<StoredTicket, 'ends' | 'received' | 'diverged'>): boolean =>
  !!(t.ends[0] || t.ends[1] || t.received[0].length || t.received[1].length || t.diverged);
/** Whether the ticket ever held evidence (`evidenceAt`, stored once): expiry applies only without it (rule 19). */
export const hasEvidence = (t: Pick<StoredTicket, 'evidenceAt'>): boolean => t.evidenceAt !== null;
/** Seat `q` is outlasted: the other seat's last request is at least `silenceMs` later than its own (stored times only). */
export function outlasted(t: Pick<StoredTicket, 'seen'>, q: 0 | 1, lim: EndingLimits): boolean {
  const mine = t.seen[q], theirs = t.seen[otherOf(q)];
  return theirs !== null && (mine === null || theirs - mine >= lim.silenceMs);
}
/** Seat `q` has a log in verification: a receipt marker younger than `pendingMaxMs`. */
const pend = (t: Pick<StoredTicket, 'received'>, q: 0 | 1, now: number, lim: EndingLimits): boolean =>
  t.received[q].some(m => now - m.at < lim.pendingMaxMs);
/** The ticket's first evidence + `decideMaxMs`: stored once, so nothing a seat sends later moves or removes it; null without evidence. */
const capOf = (t: Pick<StoredTicket, 'evidenceAt'>, lim: EndingLimits): number | null => (t.evidenceAt === null ? null : t.evidenceAt + lim.decideMaxMs);
/** The one seat whose stored log is finished; null with none or two. */
export function oneFinished(t: Pick<StoredTicket, 'ends'>): 0 | 1 | null {
  const f0 = !!t.ends[0]?.finished, f1 = !!t.ends[1]?.finished;
  return f0 === f1 ? null : f0 ? 0 : 1;
}
const tailOf = (t: Pick<StoredTicket, 'ends' | 'mutual'>, f: 0 | 1): number | null => (t.mutual ? t.ends[f]!.length - t.mutual.tick : null);

/** Whether a log of `seat` contradicts the mutual state or its own seat's checkpoints (another link there, or too short to reach them). */
export function contradictsOwn(t: StoredTicket, seat: 0 | 1, e: SeatEnd): boolean {
  const links = linksOf(e);
  return (!!t.mutual && !agrees(e, links, t.mutual.tick, t.mutual.digest)) || t.checkpoints[seat].some(c => !agrees(e, links, c.tick, c.digest));
}

/**
 * Admits a verified log of `seat`, or refuses it (null) when it contradicts the mutual state or its own seat's checkpoints
 * (another link there, or too short to reach them). Admitted, it is compared with the other seat's log and checkpoints: equal
 * links raise the mutual state (searched newest first), different ones are a divergence (the lowest). Two logs with equal
 * common links still diverge when they cannot both be honest: two finished ones, an unfinished one at least as long as a
 * finished one, or two of one length (the caller knows their digests differ).
 */
export function admitLog(t: StoredTicket, seat: 0 | 1, e: SeatEnd, now: number): { mutual: Mutual | null; diverged: Diverged | null } | null {
  const links = linksOf(e), o = otherOf(seat), oe = t.ends[o];
  if (contradictsOwn(t, seat, e)) return null;
  let m = t.mutual, d = t.diverged;
  if (oe) {
    const theirs = linksOf(oe), n = Math.min(links.length, theirs.length) / LINK_BYTES;
    let k = n;
    for (; k >= 1; k--) if (links.subarray((k - 1) * LINK_BYTES, k * LINK_BYTES).equals(theirs.subarray((k - 1) * LINK_BYTES, k * LINK_BYTES))) break;
    if (k >= 1) m = higher(m, k * STRIDE, links.subarray((k - 1) * LINK_BYTES, k * LINK_BYTES).toString('hex'));
    if (k < n) d = diverge(d, (k + 1) * STRIDE, now, o);
    else {
      const [fin, unfin] = e.finished ? [e, oe] : [oe, e];
      if ((e.finished && oe.finished) || (fin.finished && !unfin.finished && unfin.length >= fin.length) || e.length === oe.length) d = diverge(d, Math.min(e.length, oe.length), now, o);
    }
  }
  for (const c of t.checkpoints[o]) {
    if (c.tick > e.length) continue;
    if (linkAt(links, c.tick) === c.digest) m = higher(m, c.tick, c.digest);
    else d = diverge(d, c.tick, now, o);
  }
  return { mutual: m, diverged: d };
}
/** Both seats sent the same log: every link of it is confirmed. */
export function wholeLog(m: Mutual | null, e: SeatEnd): Mutual | null {
  const links = linksOf(e), k = links.length / LINK_BYTES;
  return k >= 1 ? higher(m, k * STRIDE, links.subarray((k - 1) * LINK_BYTES).toString('hex')) : m;
}

/** How an open online ticket closes: a settlement with its result, or void without a result (and without penalty). */
export type Closing = { status: 'settled'; result: VerifiedResult; /** The seat whose log the result was read from. */ from: 0 | 1 } | { status: 'void'; reason: MatchVoidReason };
export interface Decision { closing: Closing; record: ClosingRecord }

const resultAt = (t: StoredTicket, f: TickFacts, winner: 0 | 1, extra: Pick<VerifiedResult, 'ending'> & Partial<Pick<VerifiedResult, 'basis'>>): VerifiedResult => ({
  ticketId: t.id, mode: t.mode, version: t.version, winner,
  score: [f.evidence.score[0], f.evidence.score[1]], sets: [f.evidence.sets[0], f.evidence.sets[1]], setScores: f.evidence.setScores.map(p => [p[0], p[1]] as [number, number]),
  smashes: [f.smashes[0], f.smashes[1]], ...(f.longest === undefined ? {} : { longest: f.longest }), ticks: f.tick, playSeconds: f.playSeconds, checksum: f.checksum >>> 0, ...extra,
});
/** The closing record of rule `rule` on the ticket as it stands. */
export const recordOf = (t: Pick<StoredTicket, 'ends' | 'mutual' | 'seen' | 'diverged'>, rule: number, outlast: 0 | 1 | null = null): ClosingRecord => {
  const f = oneFinished(t);
  return { rule, tail: f === null ? null : tailOf(t, f), seen: [t.seen[0], t.seen[1]], outlasted: outlast, diverged: t.diverged && { ...t.diverged } };
};

/**
 * Both seats sent the same unfinished log, so all of it is confirmed (R2). The client's AFK rule read from the log in ticks: a
 * side idle for at least the expiry (minus the margin) at the last frame ran out; its deadline is its last intentional
 * frame plus the expiry. Null when no side was idle that long (then R5 or R7 decides).
 */
export function decideAgreedIdle(t: StoredTicket, f: TickFacts, lim: EndingLimits, from: 0 | 1): Closing | null {
  // The client counts the expiry in eligible milliseconds (`src/game/online-afk.ts`); the log counts ticks at the ticket's rate.
  const hz = tickHz(t.rules), afkTicks = Math.round(lim.afkMs * hz / 1000), slackTicks = Math.round(lim.afkSlackMs * hz / 1000);
  const idle = (s: 0 | 1): number => { const last = f.lastActive[s]; return last === null ? f.tick : f.tick - 1 - last; };
  const out = (s: 0 | 1): boolean => idle(s) >= afkTicks - slackTicks;
  if (!out(0) && !out(1)) return null;
  const deadline = (s: 0 | 1): number | null => (out(s) ? (f.lastActive[s] ?? -1) + afkTicks : null);
  const o = decideAfk(t.id, f.evidence as AfkEvidence, [deadline(0), deadline(1)]);
  return o.kind === 'scored' ? { status: 'settled', result: resultAt(t, f, o.winner, { ending: 'afk', basis: o.basis }), from } : { status: 'void', reason: o.reason };
}

/**
 * R3 to R8 of the decision table (design 9.4) on an open online ticket of this version, at `now`. R0 (version), R1 and R2
 * (the same log from both seats) are applied by the caller. Null: the ticket stays open (R8).
 */
export function decide(t: StoredTicket, now: number, lim: EndingLimits): Decision | null {
  const f = oneFinished(t), tail = f === null ? null : tailOf(t, f);
  // A finished log decides only with its verified result. A settle that sees the log before its result (or with another log's)
  // must not void: the ticket stays open and R7 ends it at the cap, so a result still being verified is awaited, not lost.
  const result = f !== null && t.pending && t.pending.ticks === t.ends[f]!.length ? t.pending : null;
  if (f !== null && t.mutual && tail !== null && result) {
    const o = otherOf(f), objEnd = t.ends[f]!.at + lim.objectionMs;
    const wins: Closing = { status: 'settled', result: { ...result, ending: 'one-receipt' }, from: f };
    if (now >= objEnd && !pend(t, o, now, lim)) {
      if (tail <= lim.maxTailTicks) return { closing: wins, record: recordOf(t, 3) };
      if (outlasted(t, o, lim)) return { closing: wins, record: recordOf(t, 4, o) };
    }
  }
  if (!t.ends[0]?.finished && !t.ends[1]?.finished && t.mutual) {
    for (const s of [0, 1] as const) {
      const o = otherOf(s), e = t.ends[s];
      if (!e || !outlasted(t, o, lim) || pend(t, o, now, lim)) continue;
      // A ranked departure is a loss at any score, also 0:0 (#1332, D1 on #88); other tickets void a scoreless one.
      const closing: Closing = untouched(e.end.evidence) && !t.ranked ? { status: 'void', reason: 'untouched' } : { status: 'settled', result: resultAt(t, e.end, s, { ending: 'departure' }), from: s };
      return { closing, record: recordOf(t, 5, o) };
    }
  }
  // Rule 13: a divergence does not cut a finished log with a short tail that waits for its objection time (R3 decides it).
  const r3Waits = f !== null && tail !== null && tail <= lim.maxTailTicks;
  if (t.diverged && !r3Waits && now >= t.diverged.at + lim.objectionMs) return { closing: { status: 'void', reason: 'diverged' }, record: recordOf(t, 6) };
  const cap = capOf(t, lim);
  if (cap !== null && now >= cap) {
    const reason: MatchVoidReason = !t.mutual ? 'unattested' : f !== null && !outlasted(t, otherOf(f), lim) ? 'unconfirmed' : 'interrupted';
    return { closing: { status: 'void', reason }, record: recordOf(t, 7) };
  }
  return null;
}

/**
 * When an open online ticket must be looked at again (the sweep's `due_at`): the earliest of the finished log's objection
 * end, the divergence window's end, each marker's expiry and the cap that is still ahead of `now`. Outlasting needs no
 * timer: the staying seat's next request decides it. Null without evidence.
 */
export function dueAt(t: StoredTicket, now: number, lim: EndingLimits): number | null {
  const f = oneFinished(t);
  const times = [
    f === null ? undefined : t.ends[f]!.at + lim.objectionMs,
    t.diverged ? t.diverged.at + lim.objectionMs : undefined,
    ...t.received[0].map(m => m.at + lim.pendingMaxMs),
    ...t.received[1].map(m => m.at + lim.pendingMaxMs),
    capOf(t, lim) ?? undefined,
  ].filter((n): n is number => n !== undefined && n > now);
  return times.length ? Math.min(...times) : null;
}

export interface CheckpointInput {
  tick: number; digest: string; now: number; serverVersion: string;
  /** Read once the row lock is held; its time replaces `now`, so a request that waited cannot act on a time before one already answered. */
  clock?: () => number;
}
export type CheckpointResult = { kind: 'ok' | 'not-found' | 'not-online' | 'unjoined' | 'closed' | 'expired' | 'void' | 'regress' | 'conflict' | 'ahead' | 'past-end' };
/**
 * Decides a checkpoint on the (locked, version-checked) ticket. `repeat`: the seat's latest tick with the same link: presence
 * only. `conflict`: another link than the seat's own at that tick (its latest checkpoint, its log) or one that contradicts the
 * mutual state; refused unstored. A link other than the other seat's at that tick is a divergence: stored, with the checkpoint.
 */
export function checkpointStep(t: StoredTicket, seat: 0 | 1, input: CheckpointInput, lim: EndingLimits):
  CheckpointResult | { kind: 'repeat' } | { kind: 'write'; checkpoints: Checkpoint[]; mutual: Mutual | null; diverged: Diverged | null } {
  if (t.status === 'void') return { kind: 'void' };
  if (t.mode !== 'online') return { kind: 'not-online' };
  if (!t.opponentAccountId && t.joinedAt === null) return { kind: 'unjoined' };
  if (t.status !== 'open') return { kind: 'closed' };
  if (t.expiresAt <= input.now && !hasEvidence(t)) return { kind: 'expired' };
  const { tick, digest } = input, o = otherOf(seat);
  const ring = t.checkpoints[seat], prev = ring.at(-1), own = t.ends[seat], other = t.ends[o];
  if (prev && tick < prev.tick) return { kind: 'regress' };
  if (prev && tick === prev.tick) return prev.digest === digest ? { kind: 'repeat' } : { kind: 'conflict' };
  if (own && tick > own.length) return { kind: 'past-end' };
  if (tick > allowedTicks(t, input.now, lim)) return { kind: 'ahead' };
  if (own && !agrees(own, linksOf(own), tick, digest)) return { kind: 'conflict' };
  const theirs = (other && tick <= other.length ? linkAt(linksOf(other), tick) : null) ?? t.checkpoints[o].find(c => c.tick === tick)?.digest ?? null;
  // At or below the mutual tick both seats committed alike, so the chain fixes every link there: another one contradicts it.
  if (t.mutual && tick <= t.mutual.tick && ((tick === t.mutual.tick && digest !== t.mutual.digest) || (theirs !== null && theirs !== digest))) return { kind: 'conflict' };
  return {
    kind: 'write', checkpoints: [...ring, { tick, digest, at: input.now }].slice(-CHECKPOINT_RING),
    mutual: theirs === digest ? higher(t.mutual, tick, digest) : t.mutual,
    diverged: theirs !== null && theirs !== digest ? diverge(t.diverged, tick, input.now, o) : t.diverged,
  };
}
