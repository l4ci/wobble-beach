import {
  ROUTES, MATCH_CHECKPOINT_STRIDE, MATCH_ERROR_CODES, isMatchSeatRating,
  type MatchCheckpoint, type MatchJoinRequest, type MatchPublicIdCheck, type MatchPublicIdVerdict, type MatchRankedPass, type MatchRankedPassRequest, type MatchStartReply, type MatchSubmission, type MatchTicket, type MatchTicketRequest, type MatchTicketStatus, type MatchVerdict, type TournamentBracket, type TournamentBracketRequest, type TournamentRegistration, type TournamentRegistrationReply,
} from '@wobble/shared/protocol';
import { CHECKPOINT_STRIDES } from '../../config/net';
import { createMatchChain } from '../../net/match-chain';
import type { InputFrame } from '../../sim/types';
import type { InputLog } from '../../sim/replay';
import type { AccountRequests } from '../account-request';
import { matchSubmission, uploadOutcome } from '../match-upload';
import type { OnlineRating } from '../../config/online-view';

/**
 * The client of the match ticket routes (#1078 slice 5, #1329; design note 2026-11-15, 9.3 and 9.10 rule 26). The routes exist
 * only with the server's `MATCH_VERIFY=1`: without them the ticket request answers 404 and the online match runs as before.
 */

/** A reply, or why there is none: `status` 0 for a network error, a timeout or a seat that cannot call (signed out). */
export type Reply<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: string | null; reason: string | null; retryAfterMs: number | null };
/**
 * A request that must say which profile plays: the protocol leaves `profileId` out for "none", and a request that merely forgot
 * it was paid to nobody (#2886). Here null is that "none", on purpose; the client turns it into the absent field.
 */
export type ForProfile<T extends { profileId?: string }> = Omit<T, 'profileId'> & { profileId: string | null };
export interface TicketClient {
  /** A signed-in account with a device secret: only then can a ticket be taken or joined. */
  usable(): boolean;
  /** `signal` aborts the request: the reply settles at once as a failure (status 0). Issue, join, the ranked pass and bracket take one (#1599). */
  issue(req: MatchTicketRequest, opts?: TicketCallOptions): Promise<Reply<MatchTicket>>;
  join(id: string, req: ForProfile<MatchJoinRequest>, opts?: TicketCallOptions): Promise<Reply<MatchTicket>>;
  /** A single-use pass for the signal socket's ranked queue (#1330); the server issues the ticket itself once two accounts paired. */
  rankedPass(req: ForProfile<MatchRankedPassRequest>, opts?: TicketCallOptions): Promise<Reply<MatchRankedPass>>;
  checkpoint(id: string, cp: MatchCheckpoint): Promise<Reply<null>>;
  /** 200 accepted, 202 pending and 422 rejected all carry a verdict. */
  submit(id: string, s: MatchSubmission): Promise<Reply<MatchVerdict>>;
  status(id: string): Promise<Reply<MatchTicketStatus>>;
  /**
   * The start mark of a local ticket (#2706): `200` with the match seed, which the issue answer leaves out, the same for every
   * repeat. From here the server refuses to release the ticket and counts its log.
   */
  start(id: string): Promise<Reply<MatchStartReply>>;
  /** Gives back a local ticket the client will not play (#2706): `204`; `409 ticket-started` once it has the start mark. */
  release(id: string): Promise<Reply<null>>;
  /** Whether the other seat's hello public id is the public id of that seat's account (#2370). */
  publicId(id: string, check: MatchPublicIdCheck): Promise<Reply<MatchPublicIdVerdict>>;
  /** The podium of a won local tournament (#1346 AC-7): `200 booked | already`; `409 unsettled` is a try again later, `422 refused` is final. */
  register(reg: TournamentRegistration): Promise<Reply<TournamentRegistrationReply>>;
  /** The server bracket of a local tournament (#1497): its tournament tickets name the id, and the podium books once per bracket. */
  bracket(req: TournamentBracketRequest, opts?: TicketCallOptions): Promise<Reply<TournamentBracket>>;
}
export interface TicketCallOptions { signal?: AbortSignal }

/** After a failure that backs off (`ticket-issuer.ts`: online a 404, local a transient failure) no ticket is asked for this long. */
export const TICKETS_OFF_MS = 10 * 60_000;

const failed = (status: number, error: string | null, reason: string | null = null, retryAfterMs: number | null = null) => ({ ok: false as const, status, error, reason, retryAfterMs });

/** The wire form of a `ForProfile` request: no profile is an absent field. */
const wireOf = <T extends { profileId?: string }>({ profileId, ...rest }: ForProfile<T>) => (profileId === null ? rest : { ...rest, profileId });

/** Sends through the account adapter, which owns the session, the headers and the deadline; this maps its reply to `Reply`. */
export function createTicketClient(deps: { api: AccountRequests }): TicketClient {
  async function call<T>(route: { method: string; path: string }, params: Record<string, string>, body: unknown, guard: ((v: unknown) => v is T) | null, verdictStatus = false, signal?: AbortSignal): Promise<Reply<T>> {
    const r = await deps.api.send(route, { params, body, errorBody: true, ...(signal ? { signal } : {}) });
    if (r.kind === 'signed-out') return failed(0, 'signed-out');
    if (r.status === 0) return failed(0, 'network');
    if (r.kind === 'ok' || (verdictStatus && r.status === 422)) {
      if (guard && !guard(r.body)) return failed(r.status, 'bad-reply');
      return { ok: true as const, status: r.status, body: r.body as T };
    }
    const e = (typeof r.body === 'object' && r.body !== null ? r.body : {}) as { error?: unknown; reason?: unknown };
    return failed(r.status, typeof e.error === 'string' ? e.error : null, typeof e.reason === 'string' ? e.reason : null, r.retryAfterMs);
  }
  return {
    usable: () => deps.api.usable(),
    issue: (req, opts) => call(ROUTES.matchTicket, {}, req, ROUTES.matchTicket.res, false, opts?.signal),
    join: (id, req, opts) => call(ROUTES.matchJoin, { id }, wireOf(req), ROUTES.matchJoin.res, false, opts?.signal),
    rankedPass: (req, opts) => call(ROUTES.matchRankedPass, {}, wireOf(req), ROUTES.matchRankedPass.res, false, opts?.signal),
    checkpoint: (id, cp) => call(ROUTES.matchCheckpoint, { id }, cp, null),
    submit: (id, s) => call(ROUTES.matchResult, { id }, s, ROUTES.matchResult.res, true),
    status: id => call(ROUTES.matchStatus, { id }, undefined, ROUTES.matchStatus.res),
    start: id => call(ROUTES.matchStart, { id }, undefined, ROUTES.matchStart.res),
    release: id => call(ROUTES.matchRelease, { id }, undefined, null),
    publicId: (id, check) => call(ROUTES.matchPublicId, { id }, check, ROUTES.matchPublicId.res),
    register: reg => call(ROUTES.tournamentRegistration, {}, reg, ROUTES.tournamentRegistration.res),
    bracket: (req, opts) => call(ROUTES.tournamentBracket, {}, req, ROUTES.tournamentBracket.res, false, opts?.signal),
  };
}

export interface SeatTimers { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void }
export interface SeatLog { info(line: string): void; warn(line: string): void }
/** The seat's log: the frames of the ticks that ran the sim (`runner.stepped`), the checksum of the state after them. */
export interface SeatEnd { frames: InputLog['frames']; checksum: number; leaving: boolean }
export type SeatState = 'live' | 'ended' | 'closed' | 'dropped';
export interface MatchSeat {
  readonly ticket: MatchTicket;
  /** The confirmed frame pair of the next tick that ran the sim (side 0 first); frozen ticks after a game over never come here. */
  confirmed(tick: number, pair: readonly [InputFrame, InputFrame]): void;
  /** The link is down or the match is paused: no checkpoints flow, so status reads keep the seat present. */
  idle(on: boolean): void;
  /** The match ended (any reason): one final checkpoint, the log, then status reads until the ticket closes. A leaver stops after its log. */
  ended(end: SeatEnd): void;
  /** Resolves once no request is in flight or queued (tests). */
  flush(): Promise<void>;
  readonly state: SeatState;
}

/** One status read per 15 s while the link is down, the match paused or the ticket open after the match (design 9.9, rule 26). */
export const STATUS_EVERY_MS = 15_000;
/** Reads after the end before the seat gives up: 12 minutes, past the server's 10-minute decision cap. */
export const STATUS_READS_MAX = 48;
const NETWORK_RETRIES = 3, NETWORK_RETRY_MS = 5_000, BUSY_RETRIES = 10;

/** The verdict of a closed ticket, one line, the same reason the other seat reads (design 9.4, rule 15). */
function closedLine(id: string, s: MatchTicketStatus): string | null {
  switch (s.status) {
    case 'void': return `match ticket ${id}: void (${s.reason})`;
    case 'expired': return `match ticket ${id}: expired`;
    case 'open': return null;
    case 'settled': case 'rejected': return verdictLine(id, s.verdict);
  }
}
function verdictLine(id: string, v: MatchVerdict): string | null {
  if (v.status === 'pending') return null;
  if (v.status === 'rejected') return `match ticket ${id}: rejected (${v.reason})`;
  const r = v.result;
  return `match ticket ${id}: settled (winner ${r.winner}, sets ${r.sets.join(':')}, ${r.ticks} ticks${r.ending ? `, ${r.ending}` : ''})`;
}

/**
 * What a closed ticket means for this seat's rating row (#1424): the seat's own step when the verdict carries a valid one, "no
 * change" for a ticket that changed no rating (the screen never says why), "unknown" for an accepted verdict without a usable step.
 */
function ratingOf(s: MatchTicketStatus): OnlineRating {
  if (s.status !== 'settled' || s.verdict.status !== 'accepted') return UNRATED;
  const r: unknown = s.verdict.rating;
  return acceptedRating(r);
}
function acceptedRating(r: unknown): OnlineRating {
  if (!isMatchSeatRating(r)) return { kind: 'unknown' };
  return r.kind === 'rated' ? { kind: 'rated', before: r.before, after: r.after, provisional: r.provisional } : UNRATED;
}
const UNRATED: OnlineRating = { kind: 'unrated' };

/**
 * One seat of one online ticket: feeds the digest chain one stride at a time, sends every 4th link and the last one at the
 * end, uploads the log and reads the status until the ticket closes. A refused request is never presence: the reads keep their
 * 15 s cadence (longer after `Retry-After`) whatever the server answered.
 */
export function createMatchSeat(deps: { client: TicketClient; ticket: MatchTicket; timers: SeatTimers; log: SeatLog; onRating?(r: OnlineRating): void;
  /** The first tick of the match ran on this ticket: from here it counts as played. Called once. */
  onPlayed?(): void;
  /** The match of this seat ended and its log goes out now; the session still holds that match. Called once, before `onUnsent`. */
  onEnded?(): void;
  /** The final upload gave up because of the network or a busy server: the log is not on the server yet. Called once. */
  onUnsent?(s: MatchSubmission): void }): MatchSeat {
  const { client, ticket, timers, log } = deps, id = ticket.id;
  const chain = createMatchChain(id);
  let state: SeatState = 'live';
  let next = 0, wanted = 0, sent = 0, idle = false, leaving = false;
  let pollTimer: unknown = null, reads = 0;
  let tail: Promise<void> = Promise.resolve();
  const queue = (work: () => Promise<void>): void => {
    tail = tail.then(work).catch((e: unknown) => { log.warn(`match ticket ${id}: ${String(e)}`); });
  };
  const wait = (ms: number) => new Promise<void>(resolve => { timers.set(resolve, ms); });
  /** `rating`: how the ticket closed for the rating row. A seat that gives up reading closes without one: the row stays pending (Q3, no timeout). */
  const close = (s: 'closed' | 'dropped', line: string | null, warn = false, rating?: OnlineRating): void => {
    if (state === 'closed' || state === 'dropped') return;
    state = s;
    if (pollTimer !== null) { timers.clear(pollTimer); pollTimer = null; }
    if (line) (warn ? log.warn : log.info)(line);
    if (rating) deps.onRating?.(leaving ? { kind: 'unknown' } : rating);   // the leaver never learns its step (Q2)
  };
  const open = () => state === 'live' || state === 'ended';

  function checkpoint(k: number): void {
    wanted = Math.max(wanted, k);
    queue(async () => {
      if (!open() || k < wanted || k <= sent) return;   // a newer link is queued: it confirms everything before it
      const reply = await client.checkpoint(id, { tick: k * MATCH_CHECKPOINT_STRIDE, digest: await chain.link(k) });
      if (reply.ok) { sent = Math.max(sent, k); return; }
      // The guest never joined (signed out, or its join failed): nothing this seat sends can count.
      if (reply.error === MATCH_ERROR_CODES.ticketUnjoined.error) { close('dropped', `match ticket ${id}: the other seat never joined, the match is not verified`, true, UNRATED); return; }
      if (reply.error === MATCH_ERROR_CODES.ticketVoid.error || reply.error === MATCH_ERROR_CODES.ticketClosed.error || reply.error === MATCH_ERROR_CODES.ticketExpired.error || reply.error === MATCH_ERROR_CODES.notFound.error) { pollSoon(); return; }
      if (reply.status !== 0 && reply.status !== 429) log.warn(`match ticket ${id}: checkpoint ${k * MATCH_CHECKPOINT_STRIDE} refused (${reply.error ?? reply.status})`);
    });
  }

  function wantsPolls(): boolean { return state === 'ended' ? !leaving : state === 'live' && idle; }
  function schedule(ms = STATUS_EVERY_MS): void {
    if (pollTimer !== null || !wantsPolls()) return;
    pollTimer = timers.set(() => { pollTimer = null; queue(read); }, ms);
  }
  function pollSoon(): void { if (pollTimer === null) queue(read); }
  async function read(): Promise<void> {
    if (!open() || (!wantsPolls() && state !== 'ended')) return;
    const reply = await client.status(id);
    if (state === 'ended') reads++;
    let delay = STATUS_EVERY_MS;
    if (reply.ok) {
      const line = closedLine(id, reply.body);
      if (line) { close('closed', line, reply.body.status !== 'settled', ratingOf(reply.body)); return; }
    } else if (reply.status === 404) { close('closed', `match ticket ${id}: not found`, true, UNRATED); return; }
    else if (reply.retryAfterMs !== null) delay = Math.max(delay, reply.retryAfterMs);
    if (state === 'ended' && reads >= STATUS_READS_MAX) { close('closed', `match ticket ${id}: still open after ${reads} reads, no verdict`, true); return; }
    schedule(delay);
  }

  async function upload(end: SeatEnd): Promise<void> {
    if (!open() || end.frames.length === 0) return;
    const body = matchSubmission(end);
    let network = 0, busy = 0;
    for (;;) {
      const reply = await client.submit(id, body);
      if (reply.ok) {
        const line = verdictLine(id, reply.body);
        // A refused log leaves an online ticket open (design 9.5): the status reads learn how it closes.
        if (reply.body.status === 'accepted') close('closed', line, false, acceptedRating(reply.body.rating));
        else if (line) log.warn(line);
        return;
      }
      if (reply.status === 0 && reply.error === 'network' && network++ < NETWORK_RETRIES) { await wait(NETWORK_RETRY_MS); continue; }
      if ((reply.status === 503 || reply.status === 429) && busy++ < BUSY_RETRIES) { await wait(reply.retryAfterMs ?? NETWORK_RETRY_MS); continue; }
      const outcome = uploadOutcome(reply);
      if (outcome === 'stored') return;   // `ticket-used`: this seat's log is stored already, the reads tell the verdict
      switch (reply.error) {
        case MATCH_ERROR_CODES.ticketVoid.error: close('closed', `match ticket ${id}: void (${reply.reason ?? 'unknown'})`, true, UNRATED); return;
        case MATCH_ERROR_CODES.ticketExpired.error: close('closed', `match ticket ${id}: expired`, true, UNRATED); return;
        case MATCH_ERROR_CODES.ticketUnjoined.error: close('dropped', `match ticket ${id}: the other seat never joined, the match is not verified`, true, UNRATED); return;
      }
      log.warn(`match ticket ${id}: log upload failed (${reply.error ?? reply.status})`);
      // The server never took the log (no network, or busy past the retries): the result queue sends it later (#1346).
      if (outcome === 'transient') deps.onUnsent?.(body);
      return;
    }
  }

  return {
    ticket,
    get state() { return state; },
    confirmed(tick, pair) {
      if (state !== 'live') return;
      if (tick !== next) { close('dropped', `match ticket ${id}: frame of tick ${tick} came out of order (expected ${next})`, true, { kind: 'unknown' }); return; }
      if (next === 0) deps.onPlayed?.();
      next++;
      chain.push(pair);
      if (chain.strides > 0 && next % MATCH_CHECKPOINT_STRIDE === 0 && chain.strides % CHECKPOINT_STRIDES === 0) checkpoint(chain.strides);
    },
    idle(on) {
      idle = on;
      if (!wantsPolls() && state === 'live' && pollTimer !== null) { timers.clear(pollTimer); pollTimer = null; }
      schedule();
    },
    ended(end) {
      if (state !== 'live') return;
      state = 'ended'; leaving = end.leaving;
      deps.onEnded?.();
      if (pollTimer !== null) { timers.clear(pollTimer); pollTimer = null; }
      // The final link: the last whole stride of the log (frames after it have no link, design 9.3).
      const last = Math.floor(end.frames.length / MATCH_CHECKPOINT_STRIDE);
      if (last > 0 && last <= chain.strides) checkpoint(last);
      queue(() => upload(end));
      queue(async () => {
        if (state !== 'ended') return;
        if (leaving) { close('closed', null, false, { kind: 'unknown' }); return; }   // a leaver stays silent: its presence would hold the staying seat's win (R5)
        schedule();
      });
    },
    async flush() {
      let seen: Promise<void> | null = null;
      while (seen !== tail) { seen = tail; await tail; }
    },
  };
}
