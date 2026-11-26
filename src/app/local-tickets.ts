import { CANONICAL_VERSION } from '../profile/canonical-match';
import type { MatchDeclared, MatchRequestRules, MatchStoredRules, MatchSubmission, MatchTicketRequest, TournamentFormat, TournamentRegistration } from '@wobble/shared/protocol';
import { encodeInputBody } from '../storage/input-body';
import type { GameMode, RuleInputs } from '../config/rules';
import { isTicketMode, type MatchTicketEnd, type MatchTicketGrant, type TicketMode } from '../game/session';
import { TICKETS_OFF_MS, type SeatLog, type SeatTimers, type TicketClient } from './online/match-ticket';

/**
 * Server tickets for local matches against a bot, between two players and in a tournament (#1346 slices 1 and 3, shadow). A
 * signed-in player's match plays on a server ticket when one is at hand. A `bot` or `2p` start asks, in the background, for the
 * ticket of the rematch (`take`); a `tournament` start does not, because the next match has other players: `prime` asks once the
 * next match is known and shown. A start takes the ticket an earlier request fetched (the spare) if it fits. No start ever waits
 * for the server (AC-6): the first match after loading, and any start without a fitting ticket, runs exactly as without an
 * account. At game over the log is uploaded; the server re-simulates and books a shadow ledger row. Nothing the player sees
 * depends on it: the client economy stays authoritative until the cutover.
 *
 * A tournament's tickets belong to a server bracket (#1497): `openBracket` asks for it when the run starts, and a tournament
 * request without its id asks for nothing, so a match of a run without a bracket stays unverified and the podium is not claimed.
 */

/** A ticket request gets this long; past it the request counts as failed. */
export const LOCAL_TICKET_DEADLINE_MS = 1_500;
/**
 * A fetched ticket older than this is not used: the match would start its scene clock this far back (the ticket fixed the frame
 * when it was asked for). The unused ticket expires on the server and counts only against the local cap (`sameCap`).
 */
export const SPARE_MAX_AGE_MS = 5 * 60_000;

/** The profile on each side (null: a guest or a bot). Bot: `[profile, null]`; 2p and tournament need at least one profile, never the same on both. */
export type SideProfiles = [string | null, string | null];
/** What a match start asks for: its mode, rules and bot level, the scene frame now, the profile on each side, a tournament's server bracket. */
export interface LocalTicketRequest { mode: TicketMode; rules: RuleInputs; level: number; initialFrame: number; profiles: SideProfiles; bracketId?: string }
/** A log the server did not take (no answer, a network error, a busy server): the result queue sends it later, once per profile side. */
export interface UnsentLocal { accountId: string; ticketId: string; profileId: string; side: 0 | 1; submission: MatchSubmission; expiresAt: number }
/** Waits before the retries of a tournament registration that the server could not take yet (unsettled ticket, network, busy). */
export const REGISTER_RETRY_MS: readonly number[] = [30_000, 2 * 60_000, 10 * 60_000];

export interface LocalTickets {
  /** Sync: a start for `mode` should take a ticket. False for guests, no client, the backoff window and every mode but `bot`, `2p` and `tournament`. */
  wanted(mode: GameMode): boolean;
  /**
   * Sync, never throws, never waits: the ticket an earlier request fetched when it fits `req` (mode, rules, level, both
   * profiles), the claim of each side `declared(side)` makes now (loadout, quest period), the account signed in now, and is
   * fresh; else null. The fetched ticket is dropped either way. Then, except for a tournament, asks in the background for the
   * ticket of the next start with `req`.
   */
  take(req: LocalTicketRequest): MatchTicketGrant | null;
  /**
   * Asks for the server bracket of a tournament run of `players` entrants; resolves to its id, or null (guest, no client, the
   * backoff window, no answer in time, a refusal). A failure backs off like a failed ticket.
   * Never rejects, nothing is shown.
   */
  openBracket(format: TournamentFormat, players: number): Promise<string | null>;
  /** Fetches a ticket now for a start that follows later (the next tournament match), unless a fitting one waits or a request runs. */
  prime(req: LocalTicketRequest): void;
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
  log: SeatLog;
  deadlineMs?: number;
  timers?: SeatTimers;
}

const sameInputs = (a: RuleInputs, b: RuleInputs): boolean => a.turbo === b.turbo && a.setsMode === b.setsMode
  && (Object.keys(a.custom) as (keyof RuleInputs['custom'])[]).every(k => Object.is(a.custom[k], b.custom[k]));
const sameRules = (t: MatchStoredRules, mode: TicketMode, r: RuleInputs, level: number): boolean => t.mode === mode && t.turbo === r.turbo && t.setsMode === r.setsMode && t.level === level
  && (Object.keys(r.custom) as (keyof RuleInputs['custom'])[]).every(k => Object.is(t.custom[k], r.custom[k]));

interface Spare { grant: MatchTicketGrant; req: LocalTicketRequest; at: number; account: string | null; declared: string; expiresAt: number }
/** What a taken ticket remembers until its match ends: the account that held it and the profiles that played it. */
interface Taken { account: string | null; profiles: SideProfiles; expiresAt: number }

export function createLocalTickets(deps: LocalTicketsDeps): LocalTickets {
  const { client, log } = deps;
  const timers: SeatTimers = deps.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
  const deadlineMs = deps.deadlineMs ?? LOCAL_TICKET_DEADLINE_MS;
  let offUntil = -Infinity, spare: Spare | null = null, fetching = false, wasOffline = false;
  const taken = new Map<string, Taken>();
  const inFlight = new Set<Promise<void>>(), uploads = new Set<Promise<void>>(), requests = new Set<Promise<void>>();
  const track = (run: Promise<void>, into?: Set<Promise<void>>): void => {
    for (const set of into ? [inFlight, into] : [inFlight]) { set.add(run); void run.finally(() => set.delete(run)); }
  };
  const wait = (ms: number) => new Promise<void>(resolve => { timers.set(resolve, ms); });
  /** Settles within the deadline; null when the request did not answer in time. */
  const bounded = <T>(p: Promise<T>): Promise<T | null> => new Promise((resolve, reject) => {
    const timer = timers.set(() => resolve(null), deadlineMs);
    p.then(v => { timers.clear(timer); resolve(v); }, (e: unknown) => { timers.clear(timer); reject(e); });
  });
  /** The claim of both sides a ticket asked now would carry. Side 1 counts only when it holds a profile. */
  const claimOf = (req: LocalTicketRequest, d0: MatchDeclared, d1: MatchDeclared | null): string => JSON.stringify([d0, req.profiles[1] === null ? null : d1]);
  /** The claim a ticket asked now would carry, or null when it cannot be made (then no fetched ticket fits). */
  const claimNow = (req: LocalTicketRequest): string | null => { try { return claimOf(req, deps.declared(0), req.profiles[1] === null ? null : deps.declared(1)); } catch { return null; } };
  const wanted = (mode: GameMode): boolean => isTicketMode(mode) && !!client?.usable() && deps.now() >= offUntil;
  /** Any failure (no answer in time, a refusal, a throw) backs off for `TICKETS_OFF_MS`: the player loses nothing, the server gets a rest. */
  const fail = (why: string, offline: boolean): void => {
    offUntil = deps.now() + TICKETS_OFF_MS; wasOffline = offline;
    log.warn(`match ticket: not issued (${why}), local matches are not verified for now`);
  };
  async function fetchOne(c: TicketClient, req: LocalTicketRequest): Promise<void> {
    const account = deps.account(), d0 = deps.declared(0), d1 = req.profiles[1] === null ? null : deps.declared(1);
    const rules: MatchRequestRules = { mode: req.mode, custom: { ...req.rules.custom }, turbo: req.rules.turbo, setsMode: req.rules.setsMode };
    const base = { version: CANONICAL_VERSION, declared: d0, mode: req.mode, rules, level: req.level, initialFrame: req.initialFrame };
    const body: MatchTicketRequest = req.mode === 'bot'
      ? { ...base, ...(req.profiles[0] === null ? {} : { profileId: req.profiles[0] }) }
      : { ...base, profiles: req.profiles, ...(d1 ? { declared1: d1 } : {}), ...(req.mode === 'tournament' && req.bracketId ? { bracketId: req.bracketId } : {}) };
    const reply = await bounded(c.issue(body));
    if (!reply) { fail('no answer in time', true); return; }
    if (!reply.ok) { fail(String(reply.error ?? reply.status), reply.status === 0 && reply.error !== 'signed-out'); return; }
    wasOffline = false;
    const t = reply.body;
    if (t.side === 0 && t.mode === req.mode && t.initialFrame === req.initialFrame && sameRules(t.rules, req.mode, req.rules, req.level)) {
      spare = { grant: { id: t.id, seed: t.seed, initialFrame: t.initialFrame }, req, at: deps.now(), account, declared: claimOf(req, d0, d1), expiresAt: t.expiresAt };
    } else log.warn(`match ticket ${t.id}: differs from the match, not used`);
  }
  function fetchNext(req: LocalTicketRequest): void {
    if (!client || fetching || !wanted(req.mode) || (req.mode === 'tournament' && !req.bracketId)) return;
    fetching = true;
    // `fetchOne` is async: a throw anywhere in it (even before its first await) becomes a rejection, caught here.
    track(fetchOne(client, req)
      .catch((e: unknown) => { fail(e instanceof Error ? e.message : String(e), true); })
      .finally(() => { fetching = false; }), requests);
  }
  const sameProfiles = (a: SideProfiles, b: SideProfiles): boolean => a[0] === b[0] && a[1] === b[1];
  const fits = (s: Spare, req: LocalTicketRequest): boolean => s.req.mode === req.mode && s.req.level === req.level && s.req.bracketId === req.bracketId && sameProfiles(s.req.profiles, req.profiles)
    && sameInputs(s.req.rules, req.rules) && deps.now() - s.at < SPARE_MAX_AGE_MS && s.account === deps.account() && s.declared === claimNow(req);
  /** The server did not take the log (no answer, network error, busy): hand it over once per profile side, under the account that took the ticket. */
  function handOver(end: MatchTicketEnd, submission: MatchSubmission, t: Taken | undefined): void {
    if (!t || t.account === null) return;
    for (const side of [0, 1] as const) {
      const profileId = t.profiles[side];
      if (profileId !== null) deps.unsent?.({ accountId: t.account, ticketId: end.id, profileId, side, submission, expiresAt: t.expiresAt });
    }
  }
  /** The bracket of a run: bounded like a ticket request, and any failure backs off like one. */
  async function openOne(c: TicketClient, format: TournamentFormat, players: number): Promise<string | null> {
    try {
      const reply = await bounded(c.bracket({ format, players }));
      if (!reply) { fail('bracket: no answer in time', true); return null; }
      if (!reply.ok) { fail(`bracket: ${String(reply.error ?? reply.status)}`, reply.status === 0 && reply.error !== 'signed-out'); return null; }
      wasOffline = false;
      return reply.body.bracketId;
    } catch (e) { fail(`bracket: ${e instanceof Error ? e.message : String(e)}`, true); return null; }
  }
  async function upload(end: MatchTicketEnd, t: Taken | undefined): Promise<void> {
    if (!client || end.frames.length === 0) return;
    const submission: MatchSubmission = { length: end.frames.length, body: encodeInputBody(end.frames), checksum: end.checksum >>> 0 };
    const reply = await client.submit(end.id, submission);
    if (!reply.ok) {
      log.warn(`match ticket ${end.id}: log upload failed (${reply.error ?? reply.status})`);
      if (reply.status === 0 || reply.status === 429 || reply.status >= 500) handOver(end, submission, t);
      return;
    }
    const v = reply.body;
    if (v.status === 'accepted') {
      log.info(`match ticket ${end.id}: settled (winner ${v.result.winner}, ${v.result.ticks} ticks)`);
      // The server booked the match: the numbers a live profile shows are now old (#1548). Like `handOver`, only the account that took it.
      if (t && t.account !== null && t.account === deps.account()) for (const p of t.profiles) if (p !== null) deps.settled?.(p);
    } else if (v.status === 'rejected') log.warn(`match ticket ${end.id}: rejected (${v.reason})`);
  }
  async function sendRegistration(c: TicketClient, reg: TournamentRegistration): Promise<void> {
    while (uploads.size > 0) await Promise.all([...uploads]);   // a ticket still uploading is unsettled for the server
    for (let attempt = 0; ; attempt++) {
      const reply = await c.register(reg);
      if (reply.ok) { log.info(`tournament registration: ${reply.body.status}`); return; }
      if (!(reply.status === 0 || reply.status === 409 || reply.status === 429 || reply.status >= 500)) { log.warn(`tournament registration: refused (${reply.error ?? reply.status})`); return; }
      if (attempt >= REGISTER_RETRY_MS.length) { log.warn(`tournament registration: given up (${reply.error ?? reply.status})`); return; }
      await wait(REGISTER_RETRY_MS[attempt]);
    }
  }
  return {
    wanted,
    take(req) {
      const s = spare; spare = null;
      const fit = !!s && fits(s, req);
      if (req.mode !== 'tournament') fetchNext(req);
      if (!fit) return null;
      taken.clear(); taken.set(s.grant.id, { account: s.account, profiles: req.profiles, expiresAt: s.expiresAt });
      return s.grant;
    },
    prime(req) {
      if (fetching || (spare && fits(spare, req))) return;
      fetchNext(req);
    },
    openBracket(format, players) {
      if (!client || !wanted('tournament')) return Promise.resolve(null);
      const run = openOne(client, format, players);
      track(run.then(() => undefined), requests);
      return run;
    },
    offline: () => wasOffline,
    pending() {
      if (requests.size === 0) return null;
      return (async () => { while (requests.size > 0) await Promise.all([...requests]); })();
    },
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
