import { sameEventPlaylist, type EventPlaylist, type MatchDeclared, type MatchSubmission, type TournamentFormat, type TournamentRegistration } from '@wobble/shared/protocol';
import { samePlayRules, type GameMode, type RuleInputs } from '../config/rules';
import { isTicketMode, type MatchTicketEnd, type MatchTicketGrant, type TicketMode } from '../game/session';
import type { SeatLog, SeatTimers, TicketClient } from './online/match-ticket';
import { createTicketIssuer, LOCAL_BACKOFF, ticketFailureKind, type TicketFailure } from './ticket-issuer';
import { matchSubmission, registrationOutcome, uploadOutcome, verifiedCareerWin } from './match-upload';
import type { Session } from '../game/state';
import { ruleInputs, samePersonality, startPersonality, type PersonalityPair } from '../game/match-rules';
import { botEvent, effectiveBotLevel } from '../game/weekly-event';
import { careerMatch } from '../game/career';
import type { CareerConfirmation } from '../storage/account-economy';

/**
 * Server tickets for local matches against a bot, between two players and in a tournament (#1346 slices 1 and 3, shadow). A
 * signed-in player's match plays on a server ticket when one is at hand. A `bot` or `2p` start asks, in the background, for the
 * ticket of the rematch (`take`); a `tournament` start does not, because the next match has other players: `prime` asks once the
 * next match is known and shown. A start takes the ticket an earlier request fetched (the spare) if it fits. Outside a live
 * economy ordinary starts do not wait for the server (AC-6). Live starts and signed-in career starts wait for their ticket,
 * bounded by one deadline (#1540, #2401, `start`). At game over the log is uploaded; the server re-simulates
 * and books a shadow ledger row. Nothing the player sees
 * depends on it except signed-in career progress, which waits for an accepted win; the client economy stays authoritative until the cutover.
 *
 * A tournament's tickets belong to a server bracket (#1497): `openBracket` asks for it when the run starts, and a tournament
 * request without its id asks for nothing, so a match of a run without a bracket stays unverified and the podium is not claimed.
 */

/** A ticket or bracket request gets this long; past it the request is aborted and counts as failed. */
export const LOCAL_TICKET_DEADLINE_MS = 1_500;
/**
 * A fetched ticket older than this is not used: the match would start its scene clock this far back (the ticket fixed the frame
 * when it was asked for). The unused ticket expires on the server and counts only against the local cap (`sameCap`).
 */
export const SPARE_MAX_AGE_MS = 5 * 60_000;

/** The profile on each side (null: a guest or a bot). Bot: `[profile, null]`; 2p and tournament need at least one profile, never the same on both. */
export type SideProfiles = [string | null, string | null];
/** What a match start asks for: its mode, rules and bot level, the scene frame now, the profile on each side, a tournament's server bracket. */
/** `personality`: the concrete bot pair the match plays (#1724), resolved before the request; Classic on both sides is not sent. */
export interface LocalTicketRequest { mode: TicketMode; rules: RuleInputs; level: number; initialFrame: number; profiles: SideProfiles; personality?: PersonalityPair; bracketId?: string; event?: EventPlaylist; career?: string }
/** A log the server did not take (no answer, a network error, a busy server): the result queue sends it later, with all affected profile sides. */
export interface UnsentLocal { accountId: string; ticketId: string; participants: { profileId: string; side: 0 | 1 }[]; submission: MatchSubmission; expiresAt: number; career?: CareerConfirmation; state?: 'pending' }
/** The profile id on a side of the match a ticket is for; null: a guest or a bot. */
export type SeatOf = (side: 0 | 1) => string | null;
/** A match start as far as its ticket goes, read once from the session (`startSnapshot`). */
export interface StartSnapshot {
  /** A ticket mode and not the attract match: only such a start takes a ticket, waits for one or pays nothing. */
  ticketing: boolean;
  /** This start's request, or null when it wants none: guests only, the same profile on both sides, a tournament without its bracket. */
  req: LocalTicketRequest | null;
  /** The request of the start after this one, for the spare ticket a take asks ahead (#1724: it plays the next queued personality draw). */
  next?: LocalTicketRequest | null;
  /** The server's economy is live for a seated profile (#1540). */
  live: boolean;
}
/** A start that goes ahead now: on `ticket` (null: without one); `unpaid`: no reward; `refusal`: the final server refusal, if any. */
export interface StartNow { kind: 'now'; ticket: MatchTicketGrant | null; unpaid: boolean; refusal?: string }
/** What a match start does about its ticket: go ahead now, or wait until `until` resolves (never rejects), then go ahead (`startAfterWait`). */
export type StartAnswer = StartNow | { kind: 'wait'; until: Promise<void>; cancel?(): void };

/** The ticket request of the match the session would start now, or null when it wants none (see `StartSnapshot.req`). */
function startRequest(s: Session, seat: SeatOf, draw = s.personalityDraws[0]): LocalTicketRequest | null {
  const mode = s.mode, personality = startPersonality(s, draw);
  if (!isTicketMode(mode) || s.attract) return null;
  const profiles: SideProfiles = mode === 'bot' ? [seat(0), null] : [seat(0), seat(1)];
  // a local match needs a profile on a side, and the server takes no profile twice
  if (mode !== 'bot' && ((profiles[0] === null && profiles[1] === null) || profiles[0] === profiles[1])) return null;
  if (mode !== 'tournament') {
    const e = botEvent(s), career = careerMatch(s);
    return { mode, rules: ruleInputs(s), level: effectiveBotLevel(s), initialFrame: s.match.frame, profiles, personality,
      ...(e ? { event: { kind: e.kind, catalogVersion: e.catalogVersion, weekId: e.weekId, eventId: e.eventId } } : {}),
      // A career match (#1725) names its opponent: the server books its step and first-win gold only on such a ticket.
      ...(career ? { career: career.id } : {}) };
  }
  // a tournament match belongs to the server bracket of its run (#1497); without one it asks for nothing
  const bracketId = s.tour.bracketId;
  return bracketId === undefined ? null : { mode, rules: ruleInputs(s), level: effectiveBotLevel(s), initialFrame: s.match.frame, profiles, personality, bracketId };
}
/** The ticket side of the match the session would start now. `live` is read only for a ticket mode outside the attract match. */
export function startSnapshot(s: Session, seat: SeatOf, live: () => boolean): StartSnapshot {
  const ticketing = isTicketMode(s.mode) && !s.attract;
  return ticketing ? { ticketing, req: startRequest(s, seat), next: startRequest(s, seat, s.personalityDraws[1]), live: live() } : { ticketing, req: null, next: null, live: false };
}

/** Waits before the retries of a tournament registration that the server could not take yet (unsettled ticket, network, busy). */
export const REGISTER_RETRY_MS: readonly number[] = [30_000, 2 * 60_000, 10 * 60_000];

export interface LocalTickets {
  /** Sync: a start for `mode` should take a ticket. False for guests, no client, the backoff window and every mode but `bot`, `2p` and `tournament`. */
  wanted(mode: GameMode): boolean;
  /**
   * Sync, never throws, never waits: the ticket an earlier request fetched when it fits `req` (mode, rules, level, both
   * profiles), the claim of each side `declared(side)` makes now (loadout, quest period), the account signed in now, and is
   * fresh; else null. The fetched ticket is dropped either way. Then, except for a tournament, asks in the background for the
   * ticket of the next start with `next` (default `req`; it differs in the bot personality the next start draws, #1724).
   */
  take(req: LocalTicketRequest, next?: LocalTicketRequest): MatchTicketGrant | null;
  /**
   * Asks for the server bracket of a tournament run of `players` entrants; resolves to its id, or null (guest, no client, the
   * backoff window, no answer in time, a refusal). A failure backs off like a failed ticket.
   * Never rejects, nothing is shown.
   */
  openBracket(format: TournamentFormat, players: number): Promise<string | null>;
  /** Fetches a ticket now for a start that follows later (the next tournament match), unless a fitting one waits or a request runs. */
  prime(req: LocalTicketRequest): void;
  /**
   * A match start (#1540): takes the ticket at hand when one fits, as `take` does. Without one, a live start waits for the ticket
   * or bracket request in flight (a tournament asks now); the wait ends when none is in flight or at the one deadline of this
   * start, `LOCAL_TICKET_DEADLINE_MS`, whichever comes first. Any other start goes ahead now.
   */
  start(snap: StartSnapshot): StartAnswer;
  /** The start whose wait ended: takes the ticket that arrived if it fits, else goes ahead without one. Never waits. */
  startAfterWait(snap: StartSnapshot): StartNow;
  /**
   * The tournament plan shows the next match: fetch its ticket now, so the start takes it without waiting. A run without a server
   * bracket opens one first (#1497, never waited for) and keeps it on the run only if that run is still the running one when the
   * reply arrives; then the first ticket is primed. Without the bracket the run plays unverified, as without an account.
   */
  primeTournament(s: Session, seat: SeatOf): void;
  /** True when the last attempt to get a ticket failed for being offline (no answer in time, a network error); a successful issue clears it. */
  offline(): boolean;
  /**
   * Null when no ticket or bracket request is in flight; else a promise that resolves once none is (each request is bounded by
   * the deadline). A live start without a fitting ticket waits on it (#1540). Uploads and registrations do not count.
   */
  pending(): Promise<void> | null;
  /** Fire and forget: uploads the finished match's log and logs the verdict. A log the server did not take goes to `unsent`. */
  ended(end: MatchTicketEnd): void;
  /**
   * Registers a won tournament's podium (AC-7) once its uploads are done. Retries after `REGISTER_RETRY_MS` when the server cannot
   * settle it yet; a refusal is final. Resolves when done; never rejects, nothing is shown.
   */
  register(reg: TournamentRegistration): Promise<void>;
  /** Resolves once no request or upload is in flight (tests). */
  flush(): Promise<void>;
}

export interface LocalTicketsDeps {
  client: TicketClient | null;
  now(): number;
  /** The claim of the profile on `side` (loadout, quest period); side 0 also serves a guest. */
  declared(side: 0 | 1): MatchDeclared;
  /** The signed-in account's id, or null: a ticket is only ever used by the account that fetched it. */
  account(): string | null;
  /** A log of a ticket this module took was not taken by the server: queue it for the profile on that side (the wire decides whether the queue takes it). */
  unsent?(e: UnsentLocal): void;
  /** The server accepted the log of a ticket this module took: called once per profile side, so the shown economy is read again (#1548). */
  settled?(profileId: string): void;
  /** A completed career win, fenced to the account that took its ticket. */
  careerWon?(profileId: string, opponentId: string): void;
  log: SeatLog;
  deadlineMs?: number;
  timers?: SeatTimers;
}

interface Spare { grant: MatchTicketGrant; req: LocalTicketRequest; at: number; account: string | null; declared: string; expiresAt: number }
/** What a taken ticket remembers until its match ends: the account that held it and the profiles that played it. */
interface Taken { account: string | null; profiles: SideProfiles; expiresAt: number; career?: CareerConfirmation }

export function createLocalTickets(deps: LocalTicketsDeps): LocalTickets {
  const { client, log } = deps;
  const timers: SeatTimers = deps.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
  // Transient failures back off (`LOCAL_BACKOFF`): the server gets a rest. With a live economy the start meanwhile pays nothing.
  const issuer = client ? createTicketIssuer({ client, now: deps.now, timers, deadlineMs: deps.deadlineMs ?? LOCAL_TICKET_DEADLINE_MS, backsOff: LOCAL_BACKOFF }) : null;
  let spare: Spare | null = null, fetching = false, wasOffline = false;
  let lastFailure: TicketFailure | null = null;
  let ticketGeneration = 0;
  const taken = new Map<string, Taken>();
  const inFlight = new Set<Promise<void>>(), uploads = new Set<Promise<void>>(), requests = new Set<Promise<void>>();
  const track = (run: Promise<void>, into?: Set<Promise<void>>): void => {
    for (const set of into ? [inFlight, into] : [inFlight]) { set.add(run); void run.finally(() => set.delete(run)); }
  };
  const wait = (ms: number) => new Promise<void>(resolve => { timers.set(resolve, ms); });
  /** The claim of both sides a ticket asked now would carry. Side 1 counts only when it holds a profile. */
  const claimOf = (req: LocalTicketRequest, d0: MatchDeclared, d1: MatchDeclared | null): string => JSON.stringify([d0, req.profiles[1] === null ? null : d1]);
  /** The claim a ticket asked now would carry, or null when it cannot be made (then no fetched ticket fits). */
  const claimNow = (req: LocalTicketRequest): string | null => { try { return claimOf(req, deps.declared(0), req.profiles[1] === null ? null : deps.declared(1)); } catch { return null; } };
  const wanted = (mode: GameMode): boolean => isTicketMode(mode) && !!issuer?.wanted();
  /** Remembers why this start has no ticket, so a final refusal never becomes an offline notice. */
  const fail = (f: TicketFailure, what = ''): void => {
    wasOffline = f.offline; lastFailure = f;
    log.warn(`match ticket: not issued (${what}${f.why}), local matches are not verified for now`);
  };
  async function fetchOne(req: LocalTicketRequest): Promise<void> {
    if (!issuer) return;
    const generation = ticketGeneration;
    const account = deps.account(), d0 = deps.declared(0), d1 = req.profiles[1] === null ? null : deps.declared(1);
    const got = await issuer.issue({ mode: req.mode, rules: req.rules, level: req.level, initialFrame: req.initialFrame, declared: d0, profiles: req.profiles, declared1: d1, personality: req.personality, ...(req.bracketId ? { bracketId: req.bracketId } : {}), ...(req.event ? { event: req.event } : {}), ...(req.career ? { career: req.career } : {}) });
    if (generation !== ticketGeneration) return; // a cancelled start releases its late ticket locally; the protocol has no release route
    if (got.kind === 'failed') { fail(got.failure); return; }
    wasOffline = false; lastFailure = null;
    const t = got.ticket;
    if (got.kind === 'issued') {
      spare = { grant: { id: t.id, seed: t.seed, initialFrame: t.initialFrame, weekendFactor: t.weekendFactor ?? 1 }, req, at: deps.now(), account, declared: claimOf(req, d0, d1), expiresAt: t.expiresAt };
    } else log.warn(`match ticket ${t.id}: differs from the match, not used`);
  }
  function fetchNext(req: LocalTicketRequest): void {
    if (fetching || !wanted(req.mode) || (req.mode === 'tournament' && !req.bracketId)) return;
    fetching = true;
    // `fetchOne` is async: a throw anywhere in it (even before its first await, e.g. reading the claim) becomes a rejection,
    // caught here, and counts like a failed request.
    track(fetchOne(req)
      .catch((e: unknown) => { const f = { why: e instanceof Error ? e.message : String(e), status: 0, offline: true }; issuer?.failed(f); fail(f); })
      .finally(() => { fetching = false; }), requests);
  }
  // an event ticket serves only its event match: W15 counts from the ticket's event
  const sameEvent = (a?: EventPlaylist, b?: EventPlaylist): boolean => (a === undefined && b === undefined) || sameEventPlaylist(a, b);
  const sameProfiles = (a: SideProfiles, b: SideProfiles): boolean => a[0] === b[0] && a[1] === b[1];
  const fits = (s: Spare, req: LocalTicketRequest): boolean => s.req.mode === req.mode && s.req.level === req.level && s.req.bracketId === req.bracketId && sameEvent(s.req.event, req.event) && s.req.career === req.career && sameProfiles(s.req.profiles, req.profiles)
    && samePlayRules(s.req.rules, req.rules) && samePersonality(s.req.personality, req.personality) && deps.now() - s.at < SPARE_MAX_AGE_MS && s.account === deps.account() && s.declared === claimNow(req);
  /** The server did not take the log (no answer, network error, busy): hand over the ticket with its profile sides, under the account that took the ticket. */
  function handOver(end: MatchTicketEnd, submission: MatchSubmission, t: Taken | undefined, state?: 'pending'): void {
    if (!t || t.account === null) return;
    const participants = ([0, 1] as const).flatMap(side => { const profileId = t.profiles[side]; return profileId === null ? [] : [{ profileId, side }]; });
    if (participants.length) deps.unsent?.({ accountId: t.account, ticketId: end.id, participants, submission, expiresAt: t.expiresAt, ...(t.career ? { career: t.career } : {}), ...(state ? { state } : {}) });
  }
  /** The bracket of a run: bounded like a ticket request, and a transient failure backs off like one. */
  async function openOne(format: TournamentFormat, players: number): Promise<string | null> {
    if (!issuer) return null;
    const got = await issuer.bracket({ format, players });
    if (!got.ok) { fail(got.failure, 'bracket: '); return null; }
    wasOffline = false; lastFailure = null;
    return got.body.bracketId;
  }
  async function upload(end: MatchTicketEnd, t: Taken | undefined): Promise<void> {
    if (!client || end.frames.length === 0) return;
    const submission = matchSubmission(end);
    const reply = await client.submit(end.id, submission);
    if (!reply.ok) {
      // Career logs already stored (`ticket-used`) enter the queue for status polling; other stored logs and final refusals are only logged.
      log.warn(`match ticket ${end.id}: log upload failed (${reply.error ?? reply.status})`);
      if (uploadOutcome(reply) === 'transient') handOver(end, submission, t);
      else if (uploadOutcome(reply) === 'stored' && t?.career) handOver(end, submission, t, 'pending');
      return;
    }
    const v = reply.body;
    if (v.status === 'accepted') {
      log.info(`match ticket ${end.id}: settled (winner ${v.result.winner}, ${v.result.ticks} ticks)`);
      // The server booked the match: the numbers a live profile shows are now old (#1548). Like `handOver`, only the account that took it.
      if (t && t.account !== null && t.account === deps.account()) {
        if (t.career && verifiedCareerWin(v.result)) deps.careerWon?.(t.career.profileId, t.career.opponentId);
        for (const p of t.profiles) if (p !== null) deps.settled?.(p);
      }
    } else if (v.status === 'pending' && t?.career) handOver(end, submission, t, 'pending');
    else if (v.status === 'rejected') log.warn(`match ticket ${end.id}: rejected (${v.reason})`);
  }
  async function sendRegistration(c: TicketClient, reg: TournamentRegistration): Promise<void> {
    while (uploads.size > 0) await Promise.all([...uploads]);   // a ticket still uploading is unsettled for the server
    for (let attempt = 0; ; attempt++) {
      const reply = await c.register(reg);
      if (reply.ok) { log.info(`tournament registration: ${reply.body.status}`); return; }
      if (registrationOutcome(reply) === 'final') { log.warn(`tournament registration: refused (${reply.error ?? reply.status})`); return; }
      if (attempt >= REGISTER_RETRY_MS.length) { log.warn(`tournament registration: given up (${reply.error ?? reply.status})`); return; }
      await wait(REGISTER_RETRY_MS[attempt]);
    }
  }
  function take(req: LocalTicketRequest, next: LocalTicketRequest = req): MatchTicketGrant | null {
    const s = spare; spare = null;
    const fit = !!s && fits(s, req);
    if (req.mode !== 'tournament') fetchNext(next);
    if (!fit) return null;
    taken.clear(); taken.set(s.grant.id, { account: s.account, profiles: req.profiles, expiresAt: s.expiresAt, ...(req.mode === 'bot' && req.career && req.profiles[0] ? { career: { profileId: req.profiles[0], opponentId: req.career } } : {}) });
    return s.grant;
  }
  function prime(req: LocalTicketRequest): void {
    if (fetching || (spare && fits(spare, req))) return;
    fetchNext(req);
  }
  function openBracket(format: TournamentFormat, players: number): Promise<string | null> {
    if (!client || !wanted('tournament')) return Promise.resolve(null);
    const run = openOne(format, players);
    track(run.then(() => undefined), requests);
    return run;
  }
  function pending(): Promise<void> | null {
    if (requests.size === 0) return null;
    return (async () => { while (requests.size > 0) await Promise.all([...requests]); })();
  }
  /** The ticket at hand when it fits (a bot or 2p take asks for the next one), else none; a ticket-mode start without one while offline or live pays nothing. */
  function startNow(snap: StartSnapshot): StartNow {
    if (!snap.ticketing) return { kind: 'now', ticket: null, unpaid: false };
    const ticket = snap.req && wanted(snap.req.mode) ? take(snap.req, snap.next ?? snap.req) : null;
    return { kind: 'now', ticket, unpaid: !ticket && ((wasOffline && snap.req !== null) || snap.live),
      ...(!ticket && lastFailure && ticketFailureKind(lastFailure) === 'final' ? { refusal: lastFailure.why } : {}) };
  }
  /** A live start's wait behind requests it did not send: they end first; when none brought a ticket that fits `req`, it asks once and waits for that. */
  async function ownTicket(req: LocalTicketRequest, idle: Promise<void>, generation: number): Promise<void> {
    await idle;
    if (generation !== ticketGeneration) return;
    if (spare && fits(spare, req)) return;
    fetchNext(req);
    await pending();
  }
  /** The one deadline of a waiting start: it ends on whichever comes first, the requests in flight or the deadline. Never rejects. */
  function bounded(idle: Promise<void>): Promise<void> {
    return new Promise(resolve => {
      const h = timers.set(resolve, deps.deadlineMs ?? LOCAL_TICKET_DEADLINE_MS);
      const done = (): void => { timers.clear(h); resolve(); };
      void idle.then(done, done);
    });
  }
  /** The bracket of this run (`tour.order` is rebuilt by every run) being opened right now, so a second look does not ask again. */
  let opening: unknown = null;
  function primeTournament(s: Session, seat: SeatOf): void {
    if (s.mode !== 'tournament' || !wanted('tournament')) return;
    const tour = s.tour;
    if (tour.bracketId === undefined) {
      if (tour.stage !== 'running' || opening === tour.order) return;
      const run = tour.order;
      opening = run;
      void openBracket(tour.format, tour.players.length).then(id => {
        if (opening === run) opening = null;
        if (id === null || s.tour !== tour || tour.order !== run || tour.bracketId !== undefined) return;
        tour.bracketId = id;
        primeTournament(s, seat);
      });
      return;
    }
    const req = startRequest(s, seat);
    if (req) prime(req);
  }
  return {
    wanted,
    take,
    prime,
    openBracket,
    pending,
    start(snap) {
      const req = snap.req;
      const verifyCareer = req?.career !== undefined && wanted(req.mode);
      if (!snap.ticketing || (!snap.live && !verifyCareer) || (req && spare && fits(spare, req))) return startNow(snap);
      // Live starts and signed-in career starts wait for a fitting ticket (#1920, #2401), since career progress needs verification
      // even in shadow economy. A take would ask for `next` (another personality draw),
      // which `startAfterWait` drops. The take after the wait asks for `next`.
      // A request in flight is another start's (the spare): when it brings no fitting ticket, this start asks after it.
      const other = requests.size > 0;
      if (req && !other) fetchNext(req);
      const idle = pending();
      const generation = ticketGeneration;
      return idle ? { kind: 'wait', until: bounded(req && other ? ownTicket(req, idle, generation) : idle), cancel() {
        if (generation !== ticketGeneration) return;
        ticketGeneration++; spare = null;
      } } : startNow(snap);
    },
    startAfterWait: startNow,
    primeTournament,
    offline: () => wasOffline,
    ended(end) {
      const t = taken.get(end.id); taken.delete(end.id);
      const run = upload(end, t).catch((e: unknown) => { log.warn(`match ticket ${end.id}: ${String(e)}`); });
      track(run, uploads);
    },
    register(reg) {
      if (!client) return Promise.resolve();
      const run = sendRegistration(client, reg).catch((e: unknown) => { log.warn(`tournament registration: ${String(e)}`); });
      track(run);
      return run;
    },
    async flush() { while (inFlight.size > 0) await Promise.all([...inFlight]); },
  };
}
