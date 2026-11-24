import { CANONICAL_VERSION } from '../profile/canonical-match';
import type { MatchDeclared, MatchStoredRules, MatchTicketRequest } from '@wobble/shared/protocol';
import { encodeInputBody } from '../storage/input-body';
import type { GameMode, RuleInputs } from '../config/rules';
import type { MatchTicketEnd, MatchTicketGrant } from '../game/session';
import { TICKETS_OFF_MS, type SeatLog, type SeatTimers, type TicketClient } from './online/match-ticket';

/**
 * Server tickets for local bot matches (#1346 slice 1, shadow). A signed-in player takes a ticket before a `bot` match, plays
 * on its seed and initial frame and uploads the input log at game over; the server re-simulates and books a shadow ledger
 * row. Nothing the player sees depends on it: the client economy stays authoritative, and every failure runs the match as before.
 */

/** A start waits this long for its ticket; past it the match starts without one. */
export const LOCAL_TICKET_DEADLINE_MS = 1_500;

/** What a match start asks for: its rules and bot level, the scene frame it would start on, the side-0 profile. */
export interface LocalTicketRequest { rules: RuleInputs; level: number; initialFrame: number; profileId: string | null }

export interface LocalTickets {
  /** Sync: a start for `mode` should take a ticket. False for guests, no client, the off window and every mode but `bot`. */
  wanted(mode: GameMode): boolean;
  /** The ticket for `req`, or null: refused, off, too slow, or one that differs from what was asked. Never throws. */
  issue(req: LocalTicketRequest): Promise<MatchTicketGrant | null>;
  /** Fire and forget: uploads the finished match's log and logs the verdict. */
  ended(end: MatchTicketEnd): void;
  /** Resolves once no upload is in flight (tests). */
  flush(): Promise<void>;
}

export interface LocalTicketsDeps {
  client: TicketClient | null;
  now(): number;
  declared(): MatchDeclared;
  log: SeatLog;
  deadlineMs?: number;
  timers?: SeatTimers;
}

const sameRules = (t: MatchStoredRules, r: RuleInputs, level: number): boolean => t.mode === 'bot' && t.turbo === r.turbo && t.setsMode === r.setsMode && t.level === level
  && (Object.keys(r.custom) as (keyof RuleInputs['custom'])[]).every(k => Object.is(t.custom[k], r.custom[k]));

export function createLocalTickets(deps: LocalTicketsDeps): LocalTickets {
  const { client, log } = deps;
  const timers: SeatTimers = deps.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
  const deadlineMs = deps.deadlineMs ?? LOCAL_TICKET_DEADLINE_MS;
  let offUntil = -Infinity;
  const uploads = new Set<Promise<void>>();
  /** Settles within the deadline; null when the request did not answer in time. */
  const bounded = <T>(p: Promise<T>): Promise<T | null> => new Promise(resolve => {
    const timer = timers.set(() => resolve(null), deadlineMs);
    void p.then(v => { timers.clear(timer); resolve(v); }, () => { timers.clear(timer); resolve(null); });
  });
  const wanted = (mode: GameMode): boolean => mode === 'bot' && !!client?.usable() && deps.now() >= offUntil;
  async function issue(req: LocalTicketRequest): Promise<MatchTicketGrant | null> {
    if (!client || !wanted('bot')) return null;
    const body: MatchTicketRequest = {
      version: CANONICAL_VERSION, declared: deps.declared(), mode: 'bot',
      rules: { mode: 'bot', custom: { ...req.rules.custom }, turbo: req.rules.turbo, setsMode: req.rules.setsMode },
      level: req.level, initialFrame: req.initialFrame, ...(req.profileId === null ? {} : { profileId: req.profileId }),
    };
    const reply = await bounded(client.issue(body));
    if (reply?.ok) {
      const t = reply.body;
      if (t.side === 0 && t.mode === 'bot' && t.initialFrame === req.initialFrame && sameRules(t.rules, req.rules, req.level)) return { id: t.id, seed: t.seed, initialFrame: t.initialFrame };
      log.warn(`match ticket ${t.id}: differs from the match, not verified`); return null;
    }
    if (reply?.status === 404) { offUntil = deps.now() + TICKETS_OFF_MS; return null; }
    log.warn(`match ticket: not issued (${reply ? reply.error ?? reply.status : 'no answer in time'}), the match is not verified`);
    return null;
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
    wanted, issue,
    ended(end) {
      const run = upload(end).catch((e: unknown) => { log.warn(`match ticket ${end.id}: ${String(e)}`); });
      uploads.add(run); void run.finally(() => uploads.delete(run));
    },
    async flush() { while (uploads.size > 0) await Promise.all([...uploads]); },
  };
}
