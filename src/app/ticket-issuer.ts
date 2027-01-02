import { MATCH_ERROR_CODES, type EventPlaylist, type MatchDeclared, type MatchJoinRequest, type MatchRankedPass, type MatchRankedPassRequest, type MatchStoredRules, type MatchTicket, type MatchTicketRequest, type TournamentBracket, type TournamentBracketRequest } from '@wobble/shared/protocol';
import { samePlayRules, type RuleInputs } from '../config/rules';
import type { RunRules } from '../config/run-bonuses';
import { CLASSIC_PAIR } from '../config/bot-personality';
import { personalityField, samePersonality, type PersonalityPair } from '../game/match-rules';
import type { TicketMode } from '../game/match-counts';
import { CANONICAL_VERSION } from '../profile/canonical-match';
import { TICKETS_OFF_MS, type ForProfile, type Reply, type SeatTimers, type TicketClient } from './online/match-ticket';

/**
 * The one issuer of server match tickets for online and local starts (#1599). It builds the request from the start, bounds it
 * with one deadline that aborts the fetch, applies the mode's backoff rule and checks a reply against its request. Each start
 * path keeps only its own checks (the online guest's hello, the local spare and its claim). The ranked ticket is not asked
 * for here: the server issues it on pairing; its pass is.
 */

/**
 * What a start asks a ticket for. Online names no level and no frame: the server stores the online level and frame 0; it
 * names the profile that plays, null only without one: the server books nothing for a seat without a profile (#2886). Local
 * names both, the profile on each side (null: a guest or a bot), the side-1 claim when side 1 holds a profile, and a
 * tournament's server bracket.
 */
export type TicketAsk =
  | { mode: 'online'; rules: RuleInputs; profileId: string | null; declared: MatchDeclared; event?: EventPlaylist }
  | { mode: TicketMode; rules: RuleInputs; level: number; initialFrame: number; declared: MatchDeclared; profiles: [string | null, string | null]; declared1: MatchDeclared | null; personality?: PersonalityPair; bracketId?: string; event?: EventPlaylist;
    /** Bot only (#1725): the career opponent; the server checks its record and the profile's step. */ career?: string; /** Bot only (#3118): the seed of the Bonus Run the match belongs to; the server checks its place in it. */ runSeed?: number };

/** Why no ticket came. `status` is 0 without a reply (no answer in time, a network error, a throw, signed out). */
export interface TicketFailure { why: string; status: number; offline: boolean; retryAfterMs?: number; /** What the refusal adds: the match a Bonus Run goes on from (`run-order`). */ reason?: string }
export type TicketOutcome<T> = { ok: true; body: T } | { ok: false; failure: TicketFailure };
/** `differs`: the server answered with a ticket that does not fit the request; it is not used and does not back off. */
export type IssueOutcome = { kind: 'issued'; ticket: MatchTicket } | { kind: 'differs'; ticket: MatchTicket } | { kind: 'failed'; failure: TicketFailure };

/** True when a failure pauses ticket requests: 429 uses Retry-After capped at one minute (also the fallback), other failures `TICKETS_OFF_MS`. */
export type BackoffRule = (failure: TicketFailure) => boolean;
/**
 * Online backs off only when the routes are off: a 404 means the server runs without `MATCH_VERIFY`, so every request would
 * fail alike (7ca82b0b6). A refusal or no answer only leaves this match unverified; the next match asks again. Why a timeout
 * or a refusal does not back off online: reason not recorded.
 */
export const ONLINE_BACKOFF: BackoffRule = f => f.status === 404;
/**
 * A refusal cannot be fixed by retrying the same request. No reply, a missing route (verification off), a request timeout,
 * throttling and server failures are transient. Signed out is final for this request; signing in must be able to ask at once.
 */
export function ticketFailureKind(f: TicketFailure): 'final' | 'transient' {
  if (f.status === 0) return f.why === 'signed-out' ? 'final' : 'transient';
  return f.status === 404 || f.status === 408 || f.status === 429 || f.status >= 500 ? 'transient' : 'final';
}
/** Local starts ask ahead: give an unavailable server a rest, but never pause requests after a final refusal. */
export const LOCAL_BACKOFF: BackoffRule = f => ticketFailureKind(f) === 'transient';

/** The request body of `ask`. A bot names its one profile; two-player and tournament name both sides (#1346). */
export function ticketRequest(ask: TicketAsk): MatchTicketRequest {
  const rules = { mode: ask.mode, custom: { ...ask.rules.custom }, turbo: ask.rules.turbo, setsMode: ask.rules.setsMode, ...(ask.rules.moves === undefined ? {} : { moves: ask.rules.moves }), ...(ask.rules.run && { run: { ...ask.rules.run, picks: [...ask.rules.run.picks] } }), ...(ask.rules.team && { team: { v: ask.rules.team.v, bots: ask.rules.team.bots, own: ask.rules.team.own } }) };
  const event = ask.event ? { event: { kind: ask.event.kind, catalogVersion: ask.event.catalogVersion, weekId: ask.event.weekId, eventId: ask.event.eventId } } : {};
  if (ask.mode === 'online') return { version: CANONICAL_VERSION, declared: ask.declared, mode: 'online', rules, ...(ask.profileId === null ? {} : { profileId: ask.profileId }), ...event };
  // #1724: the concrete bot pair the match plays; Classic on both sides is left out (the server reads absent as Classic).
  const base = { version: CANONICAL_VERSION, declared: ask.declared, mode: ask.mode, rules, level: ask.level, initialFrame: ask.initialFrame, ...personalityField(ask.personality ?? CLASSIC_PAIR), ...event };
  if (ask.mode === 'bot') return { ...base, ...(ask.profiles[0] === null ? {} : { profileId: ask.profiles[0], ...(ask.career ? { career: ask.career } : {}), ...(ask.runSeed === undefined ? {} : { runSeed: ask.runSeed }) }) };
  return { ...base, profiles: ask.profiles, ...(ask.declared1 ? { declared1: ask.declared1 } : {}), ...(ask.mode === 'tournament' && ask.bracketId ? { bracketId: ask.bracketId } : {}) };
}

/** The ticket's stored rules are `mode`, `rules` and the bot personality pair (absent: Classic, #1724), and `level` when one is named. */
export function ticketRulesAre(t: MatchStoredRules, mode: MatchStoredRules['mode'], rules: RuleInputs, level?: number, personality?: PersonalityPair): boolean {
  return t.mode === mode && samePlayRules(rules, t) && (level === undefined || t.level === level) && samePersonality(t.personality, personality);
}

/**
 * The issued ticket fits `ask`: side 0, its mode, its frame (online: 0), its rules and, local, its level. The event is not
 * checked: a server from before #1586 drops it and the ticket still verifies the match for gold and XP; only W15 credit is lost.
 */
export function ticketFits(t: MatchTicket, ask: TicketAsk): boolean {
  const local = ask.mode === 'online' ? null : ask;
  return t.side === 0 && t.mode === ask.mode && t.initialFrame === (local?.initialFrame ?? 0) && ticketRulesAre(t.rules, ask.mode, ask.rules, local?.level, local?.personality);
}

/** What the online guest expects of the host's ticket it joins: the id and seed of hello, under hello's rules. */
export interface JoinExpect { id: string; seed: number; rules: RuleInputs }
/** The joined ticket is the host's: side 1, online, frame 0, hello's id, seed and rules. */
export function joinFits(t: MatchTicket, e: JoinExpect): boolean {
  return t.id === e.id && t.side === 1 && t.mode === 'online' && t.seed === e.seed && t.initialFrame === 0 && ticketRulesAre(t.rules, 'online', e.rules);
}

export interface TicketIssuer {
  /** A ticket may be asked now: the client can call (signed in, device secret) and the backoff window is over. */
  wanted(): boolean;
  /** Remaining request backoff in milliseconds, or zero when no wait remains. Independent of sign-in state. */
  retryInMs(): number;
  /** Issues a ticket for `ask`. A failure backs off by the mode's rule. Never rejects. */
  issue(ask: TicketAsk): Promise<IssueOutcome>;
  /** Joins the host's ticket (online guest). Never backs off. Never rejects. */
  join(req: ForProfile<MatchJoinRequest>, expect: JoinExpect): Promise<IssueOutcome>;
  /** The pass of a ranked search (#1330). Never backs off. Never rejects. */
  pass(req: ForProfile<MatchRankedPassRequest>): Promise<TicketOutcome<MatchRankedPass>>;
  /** The server bracket of a tournament run (#1497). A failure backs off like a failed ticket. Never rejects. */
  bracket(req: TournamentBracketRequest): Promise<TicketOutcome<TournamentBracket>>;
  /** Ends the pause after a failure: the next request goes out at once. */
  askAgain(): void;
  /** A failure on the way to a request (the start's claim could not be read) counts like a failed request. */
  failed(failure: TicketFailure): void;
}

export interface TicketIssuerDeps {
  client: TicketClient;
  now(): number;
  timers: SeatTimers;
  /** Past this a request is aborted and counts as no answer in time. */
  deadlineMs: number;
  backsOff: BackoffRule;
}

export function createTicketIssuer(deps: TicketIssuerDeps): TicketIssuer {
  const { client } = deps;
  let offUntil = -Infinity;
  const failed = (failure: TicketFailure): void => {
    if (!deps.backsOff(failure)) return;
    let delay = TICKETS_OFF_MS;
    if (failure.status === 429) {
      const after = failure.retryAfterMs;
      delay = typeof after === 'number' && Number.isFinite(after) && after > 0 ? Math.min(after, 60_000) : 60_000;
    }
    offUntil = Math.max(offUntil, deps.now() + delay);
  };
  /** Settles by the deadline: past it the request is aborted and the late reply is never read. */
  async function send<T>(run: (signal: AbortSignal) => Promise<Reply<T>>): Promise<TicketOutcome<T>> {
    const abort = new AbortController();
    let timer: unknown;
    const late = new Promise<null>(resolve => { timer = deps.timers.set(() => { abort.abort(); resolve(null); }, deps.deadlineMs); });
    let reply: Reply<T> | null;
    try {
      reply = await Promise.race([run(abort.signal), late]);
    } catch (e) {
      return { ok: false, failure: { why: e instanceof Error ? e.message : String(e), status: 0, offline: true } };
    } finally { deps.timers.clear(timer); }
    if (!reply) return { ok: false, failure: { why: 'no answer in time', status: 0, offline: true } };
    if (!reply.ok) return { ok: false, failure: { why: String(reply.error ?? reply.status), status: reply.status, offline: reply.status === 0 && reply.error !== 'signed-out', ...(reply.retryAfterMs !== null ? { retryAfterMs: reply.retryAfterMs } : {}), ...(reply.reason ? { reason: reply.reason } : {}) } };
    return { ok: true, body: reply.body };
  }
  /**
   * An online request of a profile the server does not hold yet (a new one whose first sync is not through) is asked again
   * without it, under the same deadline: this seat is not booked, but the match stays verified, so the other seat is (#2886).
   */
  const sendFor = <T>(profileId: string | null, run: (profileId: string | null, signal: AbortSignal) => Promise<Reply<T>>): Promise<TicketOutcome<T>> =>
    send(async signal => {
      const reply = await run(profileId, signal);
      return !reply.ok && profileId !== null && reply.error === MATCH_ERROR_CODES.unknownProfile.error ? run(null, signal) : reply;
    });
  /**
   * A server from before #3099 refuses the arena of a run match as an unknown field. After a rollback open tabs meet one, so the
   * request goes once more without it, under the same deadline: only the arena achievement misses that match. A card (#3093) stays: a ticket without it would not pay what the match shows.
   */
  async function issueRun(ask: TicketAsk, run: RunRules, signal: AbortSignal): Promise<Reply<MatchTicket>> {
    const reply = await client.issue(ticketRequest(ask), { signal });
    if (reply.ok || run.card || reply.error !== MATCH_ERROR_CODES.invalidTicket.error) return reply;
    return client.issue(ticketRequest({ ...ask, rules: { ...ask.rules, run: { v: run.v, step: run.step, picks: run.picks } } }), { signal });
  }
  const outcome = (r: TicketOutcome<MatchTicket>, fits: (t: MatchTicket) => boolean): IssueOutcome =>
    !r.ok ? { kind: 'failed', failure: r.failure } : fits(r.body) ? { kind: 'issued', ticket: r.body } : { kind: 'differs', ticket: r.body };
  return {
    wanted: () => client.usable() && deps.now() >= offUntil,
    retryInMs: () => Math.max(0, offUntil - deps.now()),
    async issue(ask) {
      const { run } = ask.rules;
      const r = ask.mode === 'online'
        ? await sendFor(ask.profileId, (profileId, signal) => client.issue(ticketRequest({ ...ask, profileId }), { signal }))
        : await send(signal => run?.arena === undefined ? client.issue(ticketRequest(ask), { signal }) : issueRun(ask, run, signal));
      if (!r.ok) failed(r.failure);
      return outcome(r, t => ticketFits(t, ask));
    },
    async join(req, expect) {
      return outcome(await sendFor(req.profileId, (profileId, signal) => client.join(expect.id, { ...req, profileId }, { signal })), t => joinFits(t, expect));
    },
    pass: req => sendFor(req.profileId, (profileId, signal) => client.rankedPass({ ...req, profileId }, { signal })),
    async bracket(req) {
      const r = await send(signal => client.bracket(req, { signal }));
      if (!r.ok) failed(r.failure);
      return r;
    },
    askAgain: () => { offUntil = -Infinity; },
    failed,
  };
}
