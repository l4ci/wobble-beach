import { CANONICAL_VERSION } from '../profile/canonical-match';
import type { MatchDeclared, MatchStoredRules, MatchTicketRequest } from '@wobble/shared/protocol';
import { encodeInputBody } from '../storage/input-body';
import type { GameMode, RuleInputs } from '../config/rules';
import type { MatchTicketEnd, MatchTicketGrant } from '../game/session';
import { TICKETS_OFF_MS, type SeatLog, type SeatTimers, type TicketClient } from './online/match-ticket';

/**
 * Server tickets for local bot matches (#1346 slice 1, shadow). A signed-in player's bot match plays on a server ticket when one
 * is at hand: each start asks, in the background, for the ticket of the next start, and a start takes the ticket an earlier start
 * fetched if it fits. No start ever waits for the server (AC-6): the first match after loading, and any start without a fitting
 * ticket, runs exactly as without an account. At game over the log is uploaded; the server re-simulates and books a shadow ledger
 * row. Nothing the player sees depends on it: the client economy stays authoritative.
 */

/** A ticket request gets this long; past it the request counts as failed. */
export const LOCAL_TICKET_DEADLINE_MS = 1_500;
/**
 * A fetched ticket older than this is not used: the match would start its scene clock this far back (the ticket fixed the frame
 * when it was asked for). The unused ticket expires on the server and counts only against the local cap (`sameCap`).
 */
export const SPARE_MAX_AGE_MS = 5 * 60_000;

/** What a match start asks for: its rules and bot level, the scene frame now, the side-0 profile. */
export interface LocalTicketRequest { rules: RuleInputs; level: number; initialFrame: number; profileId: string | null }

export interface LocalTickets {
  /** Sync: a start for `mode` should take a ticket. False for guests, no client, the backoff window and every mode but `bot`. */
  wanted(mode: GameMode): boolean;
  /**
   * Sync, never throws, never waits: the ticket an earlier start fetched when it fits `req` (rules, level, profile), the claim
   * `declared()` makes now (loadout, quest period), the account signed in now, and is fresh; else null. The fetched ticket is
   * dropped either way. Then asks, in the background, for the ticket of the next start with `req`.
   */
  take(req: LocalTicketRequest): MatchTicketGrant | null;
  /** Fire and forget: uploads the finished match's log and logs the verdict. */
  ended(end: MatchTicketEnd): void;
  /** Resolves once no request or upload is in flight (tests). */
  flush(): Promise<void>;
}

export interface LocalTicketsDeps {
  client: TicketClient | null;
  now(): number;
  declared(): MatchDeclared;
  /** The signed-in account's id, or null: a ticket is only ever used by the account that fetched it. */
  account(): string | null;
  log: SeatLog;
  deadlineMs?: number;
  timers?: SeatTimers;
}

const sameInputs = (a: RuleInputs, b: RuleInputs): boolean => a.turbo === b.turbo && a.setsMode === b.setsMode
  && (Object.keys(a.custom) as (keyof RuleInputs['custom'])[]).every(k => Object.is(a.custom[k], b.custom[k]));
const sameRules = (t: MatchStoredRules, r: RuleInputs, level: number): boolean => t.mode === 'bot' && t.turbo === r.turbo && t.setsMode === r.setsMode && t.level === level
  && (Object.keys(r.custom) as (keyof RuleInputs['custom'])[]).every(k => Object.is(t.custom[k], r.custom[k]));

interface Spare { grant: MatchTicketGrant; req: LocalTicketRequest; at: number; account: string | null; declared: string }

export function createLocalTickets(deps: LocalTicketsDeps): LocalTickets {
  const { client, log } = deps;
  const timers: SeatTimers = deps.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
  const deadlineMs = deps.deadlineMs ?? LOCAL_TICKET_DEADLINE_MS;
  let offUntil = -Infinity, spare: Spare | null = null, fetching = false;
  const inFlight = new Set<Promise<void>>();
  const track = (run: Promise<void>): void => { inFlight.add(run); void run.finally(() => inFlight.delete(run)); };
  /** Settles within the deadline; null when the request did not answer in time. */
  const bounded = <T>(p: Promise<T>): Promise<T | null> => new Promise((resolve, reject) => {
    const timer = timers.set(() => resolve(null), deadlineMs);
    p.then(v => { timers.clear(timer); resolve(v); }, (e: unknown) => { timers.clear(timer); reject(e); });
  });
  /** The claim a ticket asked now would carry, or null when it cannot be made (then no fetched ticket fits). */
  const claimNow = (): string | null => { try { return JSON.stringify(deps.declared()); } catch { return null; } };
  const wanted = (mode: GameMode): boolean => mode === 'bot' && !!client?.usable() && deps.now() >= offUntil;
  /** Any failure (no answer in time, a refusal, a throw) backs off for `TICKETS_OFF_MS`: the player loses nothing, the server gets a rest. */
  const fail = (why: string): void => { offUntil = deps.now() + TICKETS_OFF_MS; log.warn(`match ticket: not issued (${why}), bot matches are not verified for now`); };
  async function fetchOne(c: TicketClient, req: LocalTicketRequest): Promise<void> {
    const account = deps.account(), declared = deps.declared();
    const body: MatchTicketRequest = {
      version: CANONICAL_VERSION, declared, mode: 'bot',
      rules: { mode: 'bot', custom: { ...req.rules.custom }, turbo: req.rules.turbo, setsMode: req.rules.setsMode },
      level: req.level, initialFrame: req.initialFrame, ...(req.profileId === null ? {} : { profileId: req.profileId }),
    };
    const reply = await bounded(c.issue(body));
    if (!reply) { fail('no answer in time'); return; }
    if (!reply.ok) { fail(String(reply.error ?? reply.status)); return; }
    const t = reply.body;
    if (t.side === 0 && t.mode === 'bot' && t.initialFrame === req.initialFrame && sameRules(t.rules, req.rules, req.level)) {
      spare = { grant: { id: t.id, seed: t.seed, initialFrame: t.initialFrame }, req, at: deps.now(), account, declared: JSON.stringify(declared) };
    } else log.warn(`match ticket ${t.id}: differs from the match, not used`);
  }
  function fetchNext(req: LocalTicketRequest): void {
    if (!client || fetching || !wanted('bot')) return;
    fetching = true;
    // `fetchOne` is async: a throw anywhere in it (even before its first await) becomes a rejection, caught here.
    track(fetchOne(client, req)
      .catch((e: unknown) => { fail(e instanceof Error ? e.message : String(e)); })
      .finally(() => { fetching = false; }));
  }
  async function upload(end: MatchTicketEnd): Promise<void> {
    if (!client || end.frames.length === 0) return;
    const reply = await client.submit(end.id, { length: end.frames.length, body: encodeInputBody(end.frames), checksum: end.checksum >>> 0 });
    if (!reply.ok) { log.warn(`match ticket ${end.id}: log upload failed (${reply.error ?? reply.status})`); return; }
    const v = reply.body;
    if (v.status === 'accepted') log.info(`match ticket ${end.id}: settled (winner ${v.result.winner}, ${v.result.ticks} ticks)`);
    else if (v.status === 'rejected') log.warn(`match ticket ${end.id}: rejected (${v.reason})`);
  }
  return {
    wanted,
    take(req) {
      const s = spare; spare = null;
      const fits = !!s && s.req.level === req.level && s.req.profileId === req.profileId && sameInputs(s.req.rules, req.rules) && deps.now() - s.at < SPARE_MAX_AGE_MS
        && s.account === deps.account() && s.declared === claimNow();
      fetchNext(req);
      return fits ? s.grant : null;
    },
    ended(end) {
      track(upload(end).catch((e: unknown) => { log.warn(`match ticket ${end.id}: ${String(e)}`); }));
    },
    async flush() { while (inFlight.size > 0) await Promise.all([...inFlight]); },
  };
}
