import { MATCH_ERROR_CODES, MATCH_TICKET_TTL_MS, sameEventPlaylist, type EventPlaylist, type MatchDeclared, type MatchSubmission, type TournamentFormat, type TournamentRegistration } from '@wobble/shared/protocol';
import { samePlayRules, type GameMode, type RuleInputs } from '../config/rules';
import type { MatchTicketEnd, MatchTicketGrant } from '../game/session';
import { isTicketMode, takesTicket, type TicketMode } from '../game/match-counts';
import type { SeatLog, SeatTimers, TicketClient } from './online/match-ticket';
import { createTicketIssuer, LOCAL_BACKOFF, ticketFailureKind, type TicketFailure } from './ticket-issuer';
import { matchSubmission, registrationOutcome, transientStatus, uploadOutcome, verifiedCareerWin } from './match-upload';
import type { Session } from '../game/state';
import { ruleInputs, samePersonality, startPersonality, type PersonalityPair } from '../game/match-rules';
import { botEvent, effectiveBotLevel } from '../game/weekly-event';
import { careerMatch } from '../game/career';
import { runMatch } from '../game/run-match';
import { estimateFor, type MatchAwards } from './settlement';
import type { CareerConfirmation, ResultParticipant } from '../storage/account-economy';

/**
 * Server tickets for local matches against a bot, between two players and in a tournament (#1346 slices 1 and 3, shadow). A
 * signed-in player's match plays on a server ticket when one is at hand. A `bot` or `2p` start asks, in the background, for the
 * ticket of the rematch (`take`); a `tournament` start does not, because the next match has other players: `prime` asks once the
 * next match is known and shown. A start takes the ticket an earlier request fetched (the spare) if it fits, once its start mark
 * answered the match seed (#2706: the issue answer carries none), so every start on a ticket waits for that request
 * (`MARK_WAIT_MS`). Outside a live economy ordinary starts without a ticket at hand do not wait for the server (AC-6). Live starts and signed-in bot starts (including career) wait for their ticket,
 * bounded by one deadline (#1540, #2401, `start`). At game over the log is uploaded; the server re-simulates
 * and books a shadow ledger row. Nothing the player sees
 * depends on it except signed-in career progress, which waits for an accepted win; the client economy stays authoritative until the cutover.
 *
 * A tournament's tickets belong to a server bracket (#1497): `openBracket` asks for it when the run starts, and a tournament
 * request without its id asks for nothing, so a match of a run without a bracket stays unverified and the podium is not claimed.
 */

/** Why a team match has no ticket when no request failed: the server answered with a ticket for other rules, as one from before #3327 does. */
export const NO_TEAM_TICKET = 'no-team-ticket';
/** A ticket or bracket request gets this long; past it the request is aborted and counts as failed. */
export const LOCAL_TICKET_DEADLINE_MS = 1_500;
/**
 * A fetched ticket older than this is not used: the match would start its scene clock this far back (the ticket fixed the frame
 * when it was asked for). The unused ticket is released (#2706, `giveBack`): the server closes it void, so it is no hidden loss.
 */
export const SPARE_MAX_AGE_MS = 5 * 60_000;
/** A marked ticket cannot be given back (#2773), so it is used for as long as the server takes its log, less an hour to play the match. */
const MARKED_MAX_AGE_MS = MATCH_TICKET_TTL_MS - 60 * 60_000;
/**
 * How long a start waits for the account session the device expects (#2671). Past it the start goes ahead as without an
 * account; the ticket wait that may follow has its own bound (`LOCAL_TICKET_DEADLINE_MS`).
 */
export const SESSION_WAIT_MS = 1_500;

/** The profile on each side (null: a guest or a bot). Bot: `[profile, null]`; 2p and tournament need at least one profile, never the same on both. */
export type SideProfiles = [string | null, string | null];
/** What a match start asks for: its mode, rules and bot level, the scene frame now, the profile on each side, a tournament's server bracket. */
/** `personality`: the concrete bot pair the match plays (#1724), resolved before the request; Classic on both sides is not sent. */
interface LocalTicketRequest { mode: TicketMode; rules: RuleInputs; level: number; initialFrame: number; profiles: SideProfiles; personality?: PersonalityPair; bracketId?: string; event?: EventPlaylist; career?: string; /** The Bonus Run the match belongs to (#3118). */ runSeed?: number }
/** A log the server did not take (no answer, a network error, a busy server): the result queue sends it later, with all affected profile sides. `lateGiveUp`: a bot give-up, which the server books after the ticket's expiry too (#2683). `unread`: its answer was a success that could not be read (#2788). */
export interface UnsentLocal { accountId: string; ticketId: string; participants: ResultParticipant[]; submission: MatchSubmission; expiresAt: number; career?: CareerConfirmation; state?: 'pending'; lateGiveUp?: true; unread?: true }
/** The profile id on a side of the match a ticket is for; null: a guest or a bot. */
export type SeatOf = (side: 0 | 1) => string | null;
/** A match start as far as its ticket goes, read once from the session (`startSnapshot`). */
interface StartSnapshot {
  /** A ticket mode and not the attract match: only such a start takes a ticket, waits for one or pays nothing. */
  ticketing: boolean;
  /** This start's request, or null when it wants none: guests only, the same profile on both sides, a tournament without its bracket. */
  req: LocalTicketRequest | null;
  /** The request of the start after this one, for the spare ticket a take asks ahead (#1724: it plays the next queued personality draw). */
  next?: LocalTicketRequest | null;
  /** The server's economy is live for a seated profile (#1540). */
  live: boolean;
}
/** A ticket decision ready now: `ticket` (null: without one); `unpaid`: no reward; `refusal`: why a ticket was refused; `blocked`: this match must not start without verification; `retryInMs`: the remaining request backoff for a blocked start. */
export interface StartNow { kind: 'now'; ticket: MatchTicketGrant | null; unpaid: boolean; refusal?: string; blocked?: boolean; retryInMs?: number; /** The match a refused Bonus Run goes on from (#3118); null: the server has its end. */ runFrom?: number | null; /** A match of a Bonus Run that needs a connection (#3118): the run waits at it. */ runWaits?: true }
/** What a match start does about its ticket: start or refuse now, or wait until `until` resolves (never rejects), then call `resume` to take the ticket against the current session. */
export type StartAnswer = StartNow | { kind: 'wait'; until: Promise<void>; resume(): StartNow; cancel?(): void };

/** The ticket request of the match the session would start now, or null when it wants none (see `StartSnapshot.req`). */
function startRequest(s: Session, seat: SeatOf, draw = s.personalityDraws[0]): LocalTicketRequest | null {
  const mode = s.mode, personality = startPersonality(s, draw);
  if (!isTicketMode(mode) || !takesTicket(s)) return null;
  const profiles: SideProfiles = mode === 'bot' ? [seat(0), null] : [seat(0), seat(1)];
  // a local match needs a profile on a side, and the server takes no profile twice
  if (mode !== 'bot' && ((profiles[0] === null && profiles[1] === null) || profiles[0] === profiles[1])) return null;
  if (mode !== 'tournament') {
    const e = botEvent(s), career = careerMatch(s), run = runMatch(s);
    return { mode, rules: ruleInputs(s), level: effectiveBotLevel(s), initialFrame: s.match.frame, profiles, personality,
      ...(e ? { event: { kind: e.kind, catalogVersion: e.catalogVersion, weekId: e.weekId, eventId: e.eventId } } : {}),
      // A career match (#1725) names its opponent: the server books its step and first-win gold only on such a ticket.
      ...(career ? { career: career.id } : {}), ...(run ? { runSeed: run.seed } : {}) };
  }
  // a tournament match belongs to the server bracket of its run (#1497); without one it asks for nothing
  const bracketId = s.tour.bracketId;
  return bracketId === undefined ? null : { mode, rules: ruleInputs(s), level: effectiveBotLevel(s), initialFrame: s.match.frame, profiles, personality, bracketId };
}
/** The ticket side of the match the session would start now. `live` is read only for a ticket mode outside the attract match. */
export function startSnapshot(s: Session, seat: SeatOf, live: () => boolean): StartSnapshot {
  return takesTicket(s) ? { ticketing: true, req: startRequest(s, seat), next: startRequest(s, seat, s.personalityDraws[1]), live: live() } : { ticketing: false, req: null, next: null, live: false };
}

/** Waits before the retries of a tournament registration that the server could not take yet (unsettled ticket, network, busy). */
export const REGISTER_RETRY_MS: readonly number[] = [30_000, 2 * 60_000, 10 * 60_000];
/**
 * The start mark (#2706): a local ticket's match seed comes only in the answer to its mark, so a start that plays on a ticket
 * waits for it. A mark without an answer, or one a busy server refused, is sent again after these waits; the whole wait ends at
 * `MARK_WAIT_MS`. Without the seed the match does not start on the ticket.
 */
export const MARK_RETRY_MS: readonly number[] = [300, 1_000];
export const MARK_WAIT_MS = 3_000;

export interface LocalTickets {
  /**
   * Reads the start from the session and takes a fitting ticket at hand. Without one, live starts and signed-in bot starts (including career)
   * wait for the ticket or bracket request in flight (a tournament asks now), bounded by `LOCAL_TICKET_DEADLINE_MS`. Other starts go ahead
   * now. After waiting, `resume` reads the session again and takes the arrived ticket only if it still fits; it never waits.
   * Without a fitting ticket, signed-in bots refuse with a notice; regular bot practice can still use the known offline fallback.
   * A seated bot start before the expected account session is known (`sessionPending`, #2671) first waits for it, bounded by
   * `SESSION_WAIT_MS`, then decides as above; without the session in time it goes ahead as without an account.
   */
  start(s: Session, seat: SeatOf, live: () => boolean): StartAnswer;
  /**
   * The tournament plan shows the next match: fetch its ticket now, so the start takes it without waiting. A run without a server
   * bracket opens one first (#1497, never waited for) and keeps it on the run only if that run is still the running one when the
   * reply arrives; then the first ticket is primed. Without the bracket the run plays unverified, as without an account.
   */
  primeTournament(s: Session, seat: SeatOf): void;
  /** Fire and forget: uploads the finished match's log and logs the verdict. A log the server did not take goes to `unsent`. */
  ended(end: MatchTicketEnd): void;
  /** An online match is being played on its ticket: the older kept tickets of its profile are forgotten, as for a local match (`dropOlder`). */
  onlinePlayed(t: PlayedTicket): void;
  /** What a ticket this module took remembers while its match runs, for the open match to keep (#2407); null for any other ticket. */
  takenOf(ticketId: string): Taken | null;
  /**
   * Takes a ticket up again after a reload (#2407): the continued match ends on it, so its log is uploaded and settled for the
   * account that took it, as if the page had never closed. An open match is always a bot match. Only this one ticket is held; an earlier one is forgotten, as `take` does.
   */
  restore(ticketId: string, t: Taken): void;
  /**
   * Registers a won tournament's podium (AC-7) once its uploads are done. Retries after `REGISTER_RETRY_MS` when the server cannot
   * settle it yet; a refusal is final. Resolves when done; never rejects, nothing is shown.
   */
  register(reg: TournamentRegistration): Promise<void>;
}

export interface LocalTicketsDeps {
  client: TicketClient | null;
  now(): number;
  /** The claim of the profile on `side` (loadout, quest period); side 0 also serves a guest. */
  declared(side: 0 | 1): MatchDeclared;
  /** The signed-in account's id, or null: a ticket is only ever used by the account that fetched it. */
  account(): string | null;
  /** A log of a ticket this module took was not taken by the server: queue it for the profile on that side (the wire decides whether the queue takes it). */
  unsent?: {
    /** The rewards of the match on court, taken when its log goes out (#2716): a later match does not change them. */
    awards(): MatchAwards;
    queue(e: UnsentLocal): void;
    /** Whether the queue takes the results of this profile. */
    takes?(profileId: string): boolean;
  };
  /** The server accepted the log of a ticket this module took: called once per profile side, so the shown economy is read again (#1548). */
  settled?(profileId: string): void;
  /** The server refused or rejected the log of a match for good (#2683, #2788): nothing is booked for its profiles, though the result already shows their reward. */
  refused?(ticketId: string, profileIds: string[]): void;
  /** A completed career win, fenced to the account that took its ticket. */
  careerWon?(profileId: string, opponentId: string): void;
  /**
   * The account session this device expects but has not been told yet (#2671): resolves once the session lookup has answered
   * or failed, never rejects. Null when no start has to wait for it: signed out, no account on the device, the lookup is over.
   * Absent: never waits.
   */
  sessionPending?(): Promise<void> | null;
  /** The device holds an account, but the server has not said yet who plays (#3118): no answer to the session read. */
  sessionUnknown?(): boolean;
  log: SeatLog;
  deadlineMs?: number;
  timers?: SeatTimers;
}

/** A start's wait for its ticket: `until` never rejects; `cancel` drops the ticket a cancelled start asked for, unless it is marked. */
interface TicketWait { until: Promise<void>; cancel(): void }
/**
 * A fetched ticket no start took yet. `seed` stays null until the start mark answers it (#2706); `marking` is that mark in flight,
 * `markFailure` why the last one brought no seed. `marked`: a mark reached the server or may have (its answer is out or was lost).
 */
interface Spare {
  grant: Omit<MatchTicketGrant, 'seed'>; req: LocalTicketRequest; at: number; account: string | null; declared: string; expiresAt: number;
  seed: number | null; marking: Promise<void> | null; markFailure: TicketFailure | null; marked: boolean;
}
/** A ticket a match is played on, as far as the issue order goes. Every ticket lives equally long on the server's clock, so the one that expires first was issued first. */
export interface PlayedTicket { account: string | null; profiles: readonly (string | null)[]; expiresAt: number }
/** What a taken ticket remembers until its match ends: the account that held it and the profiles that played it. */
export interface Taken { account: string | null; profiles: SideProfiles; expiresAt: number; career?: CareerConfirmation; /** A match of a Bonus Run: its log is stored before it is sent. */ run?: true }

export function createLocalTickets(deps: LocalTicketsDeps): LocalTickets {
  const { client, log } = deps;
  const timers: SeatTimers = deps.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
  // Transient failures back off (`LOCAL_BACKOFF`): the server gets a rest. With a live economy the start meanwhile pays nothing.
  const issuer = client ? createTicketIssuer({ client, now: deps.now, timers, deadlineMs: deps.deadlineMs ?? LOCAL_TICKET_DEADLINE_MS, backsOff: LOCAL_BACKOFF }) : null;
  /**
   * Marked tickets another spare replaced (#2773), oldest first. The server refuses to release them, and one left open breaks the
   * win streak and the podium, so each waits here for the next start it fits, until a newer ticket is played (`dropOlder`).
   */
  let kept: Spare[] = [];
  let spare: Spare | null = null, fetching = false, wasOffline = false;
  let lastFailure: TicketFailure | null = null;
  /** The run whose request `lastFailure` answers: a refused place says nothing about another run (#3093). */
  let failedRun: number | undefined;
  let ticketGeneration = 0;
  const taken = new Map<string, Taken>();
  /** The ticket in `taken`, when a bot match plays on it. */
  let botTicket: string | null = null;
  const uploads = new Set<Promise<void>>(), requests = new Set<Promise<void>>();
  const track = (run: Promise<void>, into: Set<Promise<void>>): void => {
    into.add(run); void run.finally(() => into.delete(run));
  };
  const wait = (ms: number) => new Promise<void>(resolve => { timers.set(resolve, ms); });
  /** The claim of both sides a ticket asked now would carry. Side 1 counts only when it holds a profile. */
  const claimOf = (req: LocalTicketRequest, d0: MatchDeclared, d1: MatchDeclared | null): string => JSON.stringify([d0, req.profiles[1] === null ? null : d1]);
  /** The claim a ticket asked now would carry, or null when it cannot be made (then no fetched ticket fits). */
  const claimNow = (req: LocalTicketRequest): string | null => { try { return claimOf(req, deps.declared(0), req.profiles[1] === null ? null : deps.declared(1)); } catch { return null; } };
  const wanted = (mode: GameMode): boolean => isTicketMode(mode) && !!issuer?.wanted();
  /** Remembers why this start has no ticket, so a final refusal never becomes an offline notice. */
  const fail = (f: TicketFailure, what = '', runSeed?: number): void => {
    wasOffline = f.offline; lastFailure = f; failedRun = runSeed;
    log.warn(`match ticket: not issued (${what}${f.why}), local matches are not verified for now`);
  };
  /**
   * Tells the server about a ticket this module will not play (#2706): the release closes it void, so the server reads it neither
   * as a left-out bracket match nor as a streak gap. Only the account that fetched it can; a ticket of another account stays
   * open, as every unused ticket did before #2706. Fire and forget: a failed release leaves the ticket as before. `closed` runs once
   * the server will not take the ticket's log any more.
   */
  function giveBack(id: string, account: string | null, closed?: () => void): void {
    if (!client || account === null || account !== deps.account()) return;
    void client.release(id).then(r => { if (r.ok || r.error === 'ticket-closed') closed?.(); if (!r.ok) log.warn(`match ticket ${id}: not released (${r.error ?? r.status})`); }, (e: unknown) => { log.warn(`match ticket ${id}: not released (${String(e)})`); });
  }
  /**
   * The start mark of the spare a start is about to play (#2706): its answer is the match seed. From the mark on the server
   * refuses to release the ticket and counts its log. Retries after `MARK_RETRY_MS` on no answer or a busy server. Resolves once
   * the spare has its seed or `markFailure`; never rejects. A repeat while one is in flight joins it; one after a failure marks
   * again (the server answers every repeat with the same seed).
   */
  function markSpare(sp: Spare): Promise<void> {
    if (!client || sp.seed !== null) return Promise.resolve();
    sp.marking ??= (async () => {
      sp.markFailure = null;
      for (let n = 0; ; n++) {
        let why: string, status: number;
        const before = sp.marked;
        sp.marked = true;
        try {
          const r = await client.start(sp.grant.id);
          if (r.ok) { sp.seed = r.body.seed; return; }
          why = r.error ?? `http ${r.status}`; status = r.status;
        } catch (e) { why = e instanceof Error ? e.message : String(e); status = 0; }
        // A final refusal marked nothing. An earlier mark without an answer may have, unless the ticket is closed or unknown.
        if (!transientStatus(status)) sp.marked = before && status !== 404 && status !== 409;
        if (!transientStatus(status) || n >= MARK_RETRY_MS.length) { sp.markFailure = { why, status, offline: status === 0 }; return; }
        await wait(MARK_RETRY_MS[n]);
      }
    })().finally(() => { sp.marking = null; });
    return sp.marking;
  }
  /** The spare makes room: a marked one is kept for the next start it fits (#2773), any other is given back. */
  function dropSpare(): void {
    const s = spare; spare = null;
    if (!s) return;
    if (s.marked) kept = [...kept.filter(k => deps.now() - k.at < MARKED_MAX_AGE_MS), s];
    else giveBack(s.grant.id, s.account);
  }
  /** The ticket a start for `req` plays on: a kept one first, because it is older and the streak counts in issue order. */
  const atHand = (req: LocalTicketRequest): Spare | null => kept.find(k => fits(k, req)) ?? (spare && fits(spare, req) ? spare : null);
  const remove = (s: Spare): void => { if (spare === s) spare = null; else kept = kept.filter(k => k !== s); };
  /**
   * A match, local or online, is played on ticket `t`: the older marked tickets of its profiles are forgotten (#2794). The streak has
   * a gap at each already, and one played now, out of issue order, would break it again. The server counts per profile, so those of
   * other profiles stay. An older spare nobody marked is no gap yet, but would break the streak when played: it is given back.
   */
  function dropOlder(t: PlayedTicket): void {
    const stays = (k: Spare): boolean => k.account !== t.account || k.expiresAt >= t.expiresAt || !k.req.profiles.some(p => p !== null && t.profiles.includes(p));
    kept = kept.filter(stays);
    if (!spare || stays(spare)) return;
    if (spare.marked) spare = null; else dropSpare();
  }
  /**
   * A kept ticket without a seed may not be marked at all (the mark never arrived). When this start and the next one do not fit
   * it, its release settles that: the server closes an unmarked ticket and refuses a marked one, which stays.
   */
  function releaseUnmarked(req: LocalTicketRequest, next: LocalTicketRequest): void {
    for (const k of kept) if (k.seed === null && !k.marking && !fits(k, req) && !fits(k, next)) giveBack(k.grant.id, k.account, () => { remove(k); });
  }
  /**
   * A start that went ahead without its marked ticket used up the bot draw the ticket was asked for (#2773). The next regular bot
   * start takes that draw again, so it fits the kept ticket; the draw it would have played comes after it.
   */
  function drawKept(s: Session, seat: SeatOf): void {
    const req = startRequest(s, seat);
    const held = spare?.marked ? [...kept, spare] : kept;   // a marked ticket stays the spare until another one is issued
    if (!req || req.mode !== 'bot' || req.career !== undefined || req.event || !wanted(req.mode) || held.some(k => fits(k, req))) return;
    const pair = held.find(k => fits(k, { ...req, personality: k.req.personality }))?.req.personality;
    if (pair) s.personalityDraws = [pair, s.personalityDraws[0]];
  }
  async function fetchOne(req: LocalTicketRequest): Promise<void> {
    if (!issuer) return;
    const generation = ticketGeneration;
    const account = deps.account(), d0 = deps.declared(0), d1 = req.profiles[1] === null ? null : deps.declared(1);
    const got = await issuer.issue({ mode: req.mode, rules: req.rules, level: req.level, initialFrame: req.initialFrame, declared: d0, profiles: req.profiles, declared1: d1, personality: req.personality, ...(req.bracketId ? { bracketId: req.bracketId } : {}), ...(req.event ? { event: req.event } : {}), ...(req.career ? { career: req.career } : {}), ...(req.runSeed === undefined ? {} : { runSeed: req.runSeed }) });
    // a cancelled start gives its late ticket back
    if (generation !== ticketGeneration) { if (got.kind !== 'failed') giveBack(got.ticket.id, account); return; }
    if (got.kind === 'failed') { fail(got.failure, '', req.runSeed); return; }
    wasOffline = false; lastFailure = null;
    const t = got.ticket;
    if (got.kind === 'issued') {
      dropSpare();   // an earlier spare that no start took
      // No seed from the issue answer: it comes with the start mark (#2706, `markSpare`).
      spare = { grant: { id: t.id, initialFrame: t.initialFrame, weekendFactor: t.weekendFactor ?? 1 }, req, at: deps.now(), account, declared: claimOf(req, d0, d1), expiresAt: t.expiresAt, seed: null, marking: null, markFailure: null, marked: false };
    } else { log.warn(`match ticket ${t.id}: differs from the match, not used`); giveBack(t.id, account); }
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
  const fits = (s: Spare, req: LocalTicketRequest): boolean => s.req.mode === req.mode && s.req.level === req.level && s.req.bracketId === req.bracketId && sameEvent(s.req.event, req.event) && s.req.career === req.career && s.req.runSeed === req.runSeed && sameProfiles(s.req.profiles, req.profiles)
    && samePlayRules(s.req.rules, req.rules) && samePersonality(s.req.personality, req.personality) && deps.now() - s.at < (s.marked ? MARKED_MAX_AGE_MS : SPARE_MAX_AGE_MS) && s.account === deps.account() && s.declared === claimNow(req);
  /** The server did not take the log (no answer, network error, busy): hand over the ticket with its profile sides, under the account that took the ticket. */
  function handOver(end: MatchTicketEnd, submission: MatchSubmission, t: Taken | undefined, awards: MatchAwards | undefined, lateGiveUp: boolean, how: { state?: 'pending'; unread?: true } = {}): void {
    if (!t || t.account === null || !awards) return;
    const participants = ([0, 1] as const).flatMap(side => { const profileId = t.profiles[side]; return profileId === null ? [] : [{ profileId, estimate: estimateFor(awards, side) }]; });
    if (participants.length) deps.unsent?.queue({ accountId: t.account, ticketId: end.id, participants, submission, expiresAt: t.expiresAt, ...(t.career ? { career: t.career } : {}), ...how, ...(lateGiveUp ? { lateGiveUp } : {}) });
  }
  /** The bracket of a run: bounded like a ticket request, and a transient failure backs off like one. */
  async function openOne(format: TournamentFormat, players: number): Promise<string | null> {
    if (!issuer) return null;
    const got = await issuer.bracket({ format, players });
    if (!got.ok) { fail(got.failure, 'bracket: '); return null; }
    wasOffline = false; lastFailure = null;
    return got.body.bracketId;
  }
  async function upload(end: MatchTicketEnd, t: Taken | undefined, awards: MatchAwards | undefined, botGiveUp: boolean): Promise<void> {
    if (!client || end.frames.length === 0) return;
    const submission = matchSubmission(end);
    // The next match of a run counts only after this one (#3118): the queue stores the log first, so a tab closed now does not lose it.
    if (t?.run && t.profiles[0] !== null && deps.unsent?.takes?.(t.profiles[0])) { handOver(end, submission, t, awards, botGiveUp); return; }
    const reply = await client.submit(end.id, submission);
    // Only the account that took the ticket hears of it, like `settled`.
    if (uploadOutcome(reply) === 'final' && t && t.account !== null && t.account === deps.account()) deps.refused?.(end.id, t.profiles.filter(p => p !== null));
    if (!reply.ok) {
      // Career logs already stored (`ticket-used`) enter the queue for status polling; other stored logs are only logged.
      log.warn(`match ticket ${end.id}: log upload failed (${reply.error ?? reply.status})`);
      if (uploadOutcome(reply) === 'transient') handOver(end, submission, t, awards, botGiveUp);
      // The server may have booked it (#2788): the queue sends the same log again, which repeats the stored verdict.
      else if (uploadOutcome(reply) === 'unknown') handOver(end, submission, t, awards, botGiveUp, { unread: true });
      else if (uploadOutcome(reply) === 'stored' && t?.career) handOver(end, submission, t, awards, botGiveUp, { state: 'pending' });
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
    } else if (v.status === 'pending' && t?.career) handOver(end, submission, t, awards, botGiveUp, { state: 'pending' });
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
    const s = atHand(req), seed = s?.seed ?? null;
    releaseUnmarked(req, next);
    // A spare for the next start stays while a kept ticket plays; any other spare this start does not take makes room.
    if (spare && spare !== s && !(s && fits(spare, next))) dropSpare();
    // A start plays only on the seed its mark answered (#2706); a marked ticket without it yet stays at hand (`unseeded`).
    if (s && seed !== null) { dropOlder({ account: s.account, profiles: req.profiles, expiresAt: s.expiresAt }); remove(s); }
    if (req.mode !== 'tournament' && (seed === null || (!next.rules.run && !atHand(next)))) fetchNext(next);   // no spare for a run (#2976): its next match has other rules
    if (!s || seed === null) return null;
    botTicket = req.mode === 'bot' ? s.grant.id : null;
    taken.clear(); taken.set(s.grant.id, { account: s.account, profiles: req.profiles, expiresAt: s.expiresAt, ...(req.mode === 'bot' && req.career && req.profiles[0] ? { career: { profileId: req.profiles[0], opponentId: req.career } } : {}), ...(req.runSeed === undefined ? {} : { run: true }) });
    return { ...s.grant, seed };
  }
  /**
   * A fitting ticket whose mark brought no seed (#2706: refused, no answer within `MARK_WAIT_MS`): the start cannot play on it.
   * Its failure stands for this start, so a start that needs a ticket is refused with its notice and any other goes ahead as after
   * a failed ticket request. The ticket stays at hand for the next start when the server may have marked it (#2773); else it is
   * given back.
   */
  function unseeded(req: LocalTicketRequest | null): void {
    const s = req && atHand(req);
    if (!req || !s || s.seed !== null) return;
    if (s.marked && !wanted(req.mode)) return;   // no mark was sent for this start: the failure that stopped requests stands
    if (!s.marked) { remove(s); giveBack(s.grant.id, s.account); }
    fail(s.markFailure ?? { why: 'start-mark-timeout', status: 0, offline: true }, 'start mark: ', s.req.runSeed);
  }
  /** The wait of a start for the seed of the fitting spare it is about to play (#2706), or null when there is nothing to wait for. */
  function seedWait(snap: StartSnapshot): Promise<void> | null {
    const req = snap.req, s = req && atHand(req);
    if (!client || !snap.ticketing || !req || !wanted(req.mode) || !s || s.seed !== null) return null;
    return bounded(markSpare(s), MARK_WAIT_MS);
  }
  function prime(req: LocalTicketRequest): void {
    if (fetching || atHand(req)) return;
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
  /** Seated signed-in bots wait for verification, including before economy cutover. Offline fallback is decided at admission. */
  const verifiedBot = (snap: StartSnapshot): boolean => snap.req?.mode === 'bot' && snap.req.profiles[0] !== null && !!client?.usable() && deps.account() !== null;
  /**
   * Two against two of a signed-in player (#3327): like a bot start it waits for its ticket, but it never waits at the door. Without a
   * ticket, also from a server that does not know such a match yet, it starts and pays nothing.
   */
  const verifiedTeam = (snap: StartSnapshot): boolean => snap.req?.rules.team !== undefined && !!client?.usable() && deps.account() !== null;
  /** No answer from the server, or none it can give now. Verification that is off (404) counts too, as for a career match. */
  const unreachable = (f: TicketFailure | null): boolean => f !== null && (f.offline || f.status === 404 || f.status === 408 || f.status >= 500);
  /** A seated match of a Bonus Run on a device whose account is not known yet: it must not start as a guest's (#3118). */
  const unknownRun = (snap: StartSnapshot): boolean => snap.req?.runSeed !== undefined && snap.req.profiles[0] !== null && deps.account() === null && !!deps.sessionUnknown?.();
  /** The ticket at hand when it fits (a bot or 2p take asks for the next one), else none; a ticket-mode start without one while offline or live pays nothing. */
  function startNow(snap: StartSnapshot): StartNow {
    if (!snap.ticketing) return { kind: 'now', ticket: null, unpaid: false };
    if (unknownRun(snap)) return { kind: 'now', ticket: null, unpaid: false, blocked: true, runWaits: true };
    unseeded(snap.req);
    if (lastFailure?.why === MATCH_ERROR_CODES.runOrder.error && failedRun !== snap.req?.runSeed) lastFailure = null;
    // Regular bot practice stays available during known outages. Only network failures are called offline; an HTTP outage
    // carries its refusal instead. Disabled verification keeps the existing shadow rewards. Career and a Bonus Run (#3118) always need a ticket.
    const bot = verifiedBot(snap), isRun = snap.req?.runSeed !== undefined, ordinaryBot = bot && snap.req?.career === undefined && !isRun;
    const serverOutage = lastFailure !== null && (lastFailure.status === 408 || lastFailure.status >= 500);
    const practiceFallback = ordinaryBot && unreachable(lastFailure);
    const team = verifiedTeam(snap), needsTicket = bot && !practiceFallback && !team;
    const retryInMs = issuer?.retryInMs() ?? 0;
    const blocked: StartNow = { kind: 'now', ticket: null, unpaid: false, blocked: true, refusal: lastFailure?.why ?? 'verifier-busy', ...(retryInMs > 0 ? { retryInMs } : {}),
      ...(lastFailure?.why === MATCH_ERROR_CODES.runOrder.error ? { runFrom: Number(lastFailure.reason) || null } : {}),
      ...(isRun && unreachable(lastFailure) ? { runWaits: true as const } : {}) };
    // Taking asks ahead. A refused start must not spend another request on a match that never opened.
    if (needsTicket && (!snap.req || (atHand(snap.req)?.seed ?? null) === null)) return blocked;
    const ticket = snap.req && wanted(snap.req.mode) ? take(snap.req, snap.next ?? snap.req) : null;
    if (!ticket && needsTicket) return blocked;
    const unpaidBotOutage = ordinaryBot && serverOutage;
    // Verification that is off (404) keeps the shadow rewards of a team match too; any other way to no ticket pays nothing.
    const unpaidTeam = team && lastFailure?.status !== 404;
    return { kind: 'now', ticket, unpaid: !ticket && (unpaidBotOutage || unpaidTeam || (wasOffline && snap.req !== null) || snap.live),
      ...(!ticket && lastFailure && (ticketFailureKind(lastFailure) === 'final' || unpaidBotOutage) ? { refusal: lastFailure.why } : !ticket && unpaidTeam && !wasOffline ? { refusal: NO_TEAM_TICKET } : {}) };
  }
  /** A live start's wait behind requests it did not send: they end first; when none brought a ticket that fits `req`, it asks once and waits for that. */
  async function ownTicket(req: LocalTicketRequest, idle: Promise<void>, generation: number): Promise<void> {
    await idle;
    if (generation !== ticketGeneration) return;
    if (atHand(req)) return;
    fetchNext(req);
    await pending();
  }
  /** The one deadline of a waiting start: it ends on whichever comes first, the requests in flight or the deadline. Never rejects. */
  function bounded(idle: Promise<void>, ms = deps.deadlineMs ?? LOCAL_TICKET_DEADLINE_MS): Promise<void> {
    return new Promise(resolve => {
      const h = timers.set(resolve, ms);
      const done = (): void => { timers.clear(h); resolve(); };
      void idle.then(done, done);
    });
  }
  /**
   * The wait of a start without a fitting ticket at hand, or null when it decides now. Live starts and signed-in bot starts wait
   * for a fitting ticket (#2440), including shadow economy. A refused start must not play an unverified result. A take would ask
   * for `next` (another personality draw), which the continuation would drop. The take after the wait asks for `next`.
   */
  function ticketWait(snap: StartSnapshot): TicketWait | null {
    const req = snap.req;
    if (!snap.ticketing || unknownRun(snap) || (!snap.live && !verifiedBot(snap) && !verifiedTeam(snap)) || (req && atHand(req))) return null;
    // A request in flight is another start's (the spare): when it brings no fitting ticket, this start asks after it.
    const other = requests.size > 0;
    if (req && !other) fetchNext(req);
    const idle = pending();
    if (!idle) return null;
    const generation = ticketGeneration;
    return { until: bounded(req && other ? ownTicket(req, idle, generation) : idle), cancel() {
      if (generation !== ticketGeneration) return;
      ticketGeneration++;
      if (!spare?.marked) dropSpare();   // a marked spare stays for the next start (#2773)
    } };
  }
  /**
   * A seated bot start (career included) while the device expects an account session that is not known yet (#2671): the lookup
   * to wait for, else null. Such a start would wait for its ticket once signed in; any other start is decided as without one.
   */
  const sessionWait = (snap: StartSnapshot): Promise<void> | null =>
    client && snap.req && (snap.req.mode === 'bot' || snap.req.rules.team) && snap.req.profiles[0] !== null && deps.account() === null ? deps.sessionPending?.() ?? null : null;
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
    start(s, seat, live) {
      drawKept(s, seat);
      const snap = startSnapshot(s, seat, live);
      // The run waits for the connection, and each press tries again (#3118). A pause the server asked for (429) stays.
      if (snap.req?.runSeed !== undefined && unreachable(lastFailure)) issuer?.askAgain();
      const resume = (): StartNow => startNow(startSnapshot(s, seat, live));
      const session = sessionWait(snap);
      if (session) {
        // The session first, then the ticket this start asks for once it is signed in. Each wait has its own bound.
        let stopped = false, ticket: TicketWait | null = null;
        const until = bounded(session, SESSION_WAIT_MS).then(async () => {
          if (stopped) return;
          ticket = ticketWait(startSnapshot(s, seat, live));
          if (ticket) await ticket.until;
          if (!stopped) await seedWait(startSnapshot(s, seat, live));
        });
        return { kind: 'wait', until, resume, cancel() { stopped = true; ticket?.cancel(); } };
      }
      // The ticket first (when none fits), then its seed from the start mark (#2706); each wait has its own bound.
      const wait = ticketWait(snap);
      if (wait) {
        let stopped = false;   // a start cancelled before its ticket came marks nothing
        return { kind: 'wait', until: wait.until.then(() => (stopped ? null : seedWait(startSnapshot(s, seat, live))) ?? undefined), resume, cancel() { stopped = true; wait.cancel(); } };
      }
      const seeding = seedWait(snap);
      return seeding ? { kind: 'wait', until: seeding, resume } : startNow(snap);
    },
    primeTournament,
    onlinePlayed: dropOlder,
    takenOf: id => taken.get(id) ?? null,
    restore(id, t) { botTicket = id; taken.clear(); taken.set(id, { account: t.account, profiles: [t.profiles[0], t.profiles[1]], expiresAt: t.expiresAt, ...(t.career ? { career: { ...t.career } } : {}), ...(t.run ? { run: true } : {}) }); },
    ended(end) {
      const t = taken.get(end.id), awards = deps.unsent?.awards(); taken.delete(end.id);
      if (awards) awards.ticketId = end.id;   // the board of this match can be found again by its ticket (`endUnpaid`)
      const run = upload(end, t, awards, !!end.giveUp && botTicket === end.id).catch((e: unknown) => { log.warn(`match ticket ${end.id}: ${String(e)}`); });
      track(run, uploads);
    },
    register(reg) {
      if (!client) return Promise.resolve();
      const run = sendRegistration(client, reg).catch((e: unknown) => { log.warn(`tournament registration: ${String(e)}`); });
      return run;
    },
  };
}
