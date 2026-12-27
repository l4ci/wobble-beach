import type { MatchDeclared, MatchRankedPass, MatchTicket, RankedMode, WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { searchRules, type RuleInputs } from '../../config/rules';
import type { MatchPolicy } from '../../config/match-policy';
import type { HandshakePreview, HandshakeResult } from '../../net/handshake';
import { CANONICAL_VERSION } from '../../profile/canonical-match';
import { ticketRulesAre, type TicketIssuer } from '../ticket-issuer';
import type { SeatLog, SeatTimers } from './match-ticket';

export interface SeatTicketDeps {
  /** Null without an account API: no seat ever has a ticket. */
  issuer: TicketIssuer | null;
  /** The ticket routes can be called now (signed in). */
  usable(): boolean;
  /** The profile that plays on this seat now; null without one. The server books the match for the one a request names. */
  profile(): string | null;
  /** What this seat claims at match start. */
  declared(): MatchDeclared;
  log: SeatLog;
  /** Clock of the bounded waits (the ranked ticket). Default: `setTimeout`. */
  timers?: SeatTimers;
}

/** How long a host waits for its ticket before `hello`, a guest for its join before `welcome`, and a ranked seat for the server's ticket: past it the match runs unverified (or the ranked pairing ends). */
export const TICKET_DEADLINE_MS = 3_000;

/** The host's ticket for its hello: a ticket, none (the match runs unverified), or `refused` (a ranked room that never runs). */
export type HostTicket = MatchTicket | null | 'refused';

/** The ranked ticket of one attempt: the server sends it on the socket, the seat waits for it (#1330). Lives and dies with its attempt. */
export interface RankedWait {
  /** The profile the search's pass named (`pass` sets it): the server's ticket is that profile's. */
  profileId: string | null;
  /** The mode the search's pass asked for (`pass` sets it, #2926): a ticket of the other mode never fits. */
  mode: RankedMode;
  /** The server's ticket for this pairing came in; hands it to a waiter, or keeps it for the next `next`. */
  deliver(t: MatchTicket): void;
  /** The ticket held, or the next one within the deadline; null when none came in time. */
  next(): Promise<MatchTicket | null>;
}

/** What a seat asks of its attempt's tickets. */
export type TicketIntent =
  /** Host of a first link: before `hello`. */
  | { kind: 'host'; policy: MatchPolicy['ticket']; rules: RuleInputs; event: WeeklyEventDescriptor | null }
  /** Guest of a first link or a rematch, on the host's hello: `paired` admits the server's ranked ticket, any other policy joins the host's. */
  | { kind: 'guest'; policy: MatchPolicy['ticket']; preview: HandshakePreview };

/** The attempt as the tickets see it. */
export interface TicketAttempt { ranked: RankedWait }

/** Which server ticket an online match runs on, and whether a ticket belongs to the seat about to play (#1329, #1330). */
export interface SeatTickets {
  /** False keeps the handshake synchronous, exactly as without tickets: signed out, no account API, or routes off (404). */
  wanted(): boolean;
  /** Host of a casual, event or rematch match: the issued ticket, or null (not wanted, routes off, refused or too slow). Never fails. */
  issue(rules: RuleInputs, event?: WeeklyEventDescriptor | null): Promise<MatchTicket | null>;
  /** Host of a first link: `paired` takes the server's ranked ticket from `ranked`, `issued` asks the ticket route when wanted. */
  forHost(policy: MatchPolicy['ticket'], rules: RuleInputs, event: WeeklyEventDescriptor | null, ranked: () => Promise<MatchTicket | null>): Promise<HostTicket>;
  /** Guest of a casual, event or rematch match: joins the ticket the host's hello names; null leaves the match unverified. */
  forGuest(preview: HandshakePreview): Promise<MatchTicket | null>;
  /** Ranked guest: the server's ticket when hello names exactly it; null drops the pairing. */
  forRankedGuest(ticket: MatchTicket | null, preview: HandshakePreview, mode?: RankedMode): MatchTicket | null;
  /** The pass a ranked search of this attempt connects with, and the mode of its queue when the server names one (#2926); null when the server gave none in time. */
  pass(wait: RankedWait, mode?: RankedMode): Promise<MatchRankedPass | null>;
  /** A fresh ranked wait for one attempt. */
  rankedWait(): RankedWait;
  /**
   * The one call for the ticket of an attempt, ranked or not. Host: a ticket, null (unverified) or `refused` (a ranked room that never runs).
   * Guest: the ticket its handshake joins, null (unverified, casual), or `refused` (a ranked pairing the hello does not fit: dropped).
   */
  ticketFor(attempt: TicketAttempt, intent: TicketIntent): Promise<HostTicket>;
  /** The ticket when it belongs to this match and side; null plays the match unverified. */
  seat(ticket: MatchTicket | null, result: HandshakeResult, side: 0 | 1): MatchTicket | null;
}

export function createSeatTickets(deps: SeatTicketDeps): SeatTickets {
  const { issuer, log } = deps;
  const wanted = (): boolean => !!issuer?.wanted();
  /** The profile each ticket was asked for, which `seat` compares with the one that plays. */
  const askedFor = new WeakMap<MatchTicket, string | null>();
  const askedBy = (t: MatchTicket, profileId: string | null): MatchTicket => { askedFor.set(t, profileId); return t; };
  async function issue(rules: RuleInputs, event?: WeeklyEventDescriptor | null): Promise<MatchTicket | null> {
    if (!issuer?.wanted()) return null;
    const profileId = deps.profile();
    const got = await issuer.issue({ mode: 'online', rules, profileId, declared: deps.declared(),
      ...(event ? { event: { kind: event.kind, catalogVersion: event.catalogVersion, weekId: event.weekId, eventId: event.eventId } } : {}) });
    if (got.kind === 'issued') return askedBy(got.ticket, profileId);
    if (got.kind === 'differs') { log.warn(`match ticket ${got.ticket.id}: differs from the match, not verified`); return null; }
    if (got.failure.status !== 404) log.warn(`match ticket: not issued (${got.failure.why}), the match is not verified`);
    return null;
  }
  /** The server's ranked ticket of a seat: online, frame 0, the seat's side and the rules it plays. */
  const rankedFits = (t: MatchTicket, side: 0 | 1, rules: RuleInputs): boolean =>
    t.side === side && t.mode === 'online' && t.initialFrame === 0 && ticketRulesAre(t.rules, 'online', rules);
  const timers: SeatTimers = deps.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
  /** Settles within the deadline: the value, or null when `p` did not answer in time or failed. */
  const bounded = <T>(p: Promise<T>): Promise<T | null> => new Promise(resolve => {
    const timer = timers.set(() => resolve(null), TICKET_DEADLINE_MS);
    void p.then(v => { timers.clear(timer); resolve(v); }, () => { timers.clear(timer); resolve(null); });
  });
  const seats: SeatTickets = {
    wanted,
    issue,
    rankedWait() {
      let held: MatchTicket | null = null, waiter: ((t: MatchTicket) => void) | null = null;
      const wait: RankedWait = {
        profileId: null, mode: 'classic',
        deliver(t) { held = askedBy(t, wait.profileId); waiter?.(t); waiter = null; },
        next: () => held ? Promise.resolve(held) : bounded(new Promise<MatchTicket>(resolve => { waiter = resolve; })),
      };
      return wait;
    },
    async pass(wait, mode) {
      if (!issuer) return null;
      wait.profileId = deps.profile(); wait.mode = mode ?? 'classic';
      const got = await issuer.pass({ version: CANONICAL_VERSION, profileId: wait.profileId, declared: deps.declared(), ...(mode ? { mode } : {}) });
      return got.ok ? got.body : null;
    },
    ticketFor(attempt, intent) {
      if (intent.policy === 'none') return Promise.resolve(null);
      if (intent.kind === 'host') return seats.forHost(intent.policy, intent.rules, intent.event, () => attempt.ranked.next());
      if (intent.policy !== 'paired') return seats.forGuest(intent.preview);
      return attempt.ranked.next().then(got => seats.forRankedGuest(got, intent.preview, attempt.ranked.mode) ?? 'refused');
    },
    async forHost(policy, rules, event, ranked) {
      // The server re-simulates with the ticket's seed, so the ticket comes before `hello` (#1329).
      if (policy === 'issued') return wanted() ? issue(rules, event) : null;
      const t = await ranked();
      if (t && rankedFits(t, 0, rules)) return t;
      log.warn(`ranked ticket ${t?.id ?? '(none)'}: ${t ? 'not for this seat or these rules' : 'did not come'}, the room never runs`);
      return 'refused';
    },
    async forGuest(preview) {
      const id = preview.ticket;
      if (id === undefined || !issuer || !deps.usable()) return null;
      const profileId = deps.profile();
      const got = await issuer.join({ version: CANONICAL_VERSION, profileId, declared: deps.declared() }, { id, seed: preview.seed, rules: preview.rules });
      if (got.kind === 'failed') { log.warn(`match ticket ${id}: not joined (${got.failure.why}), the match is not verified`); return null; }
      if (got.kind === 'differs') { log.warn(`match ticket ${id}: differs from the host's hello, the match is not verified`); return null; }
      return askedBy(got.ticket, profileId);
    },
    forRankedGuest(t, preview, mode = 'classic') {
      if (t && rankedFits(t, 1, preview.rules) && t.id === preview.ticket && t.seed === preview.seed && ticketRulesAre(t.rules, 'online', searchRules(mode))) return t;
      log.warn(`ranked ticket ${t?.id ?? '(none)'}: ${t ? 'differs from the host\'s hello' : 'did not come'}, the pairing is dropped`);
      return null;
    },
    seat(t, result, side) {
      if (!t) return null;
      if (t.side !== side || t.seed !== result.seed) { log.warn(`match ticket ${t.id}: not this match, not verified`); return null; }
      // The profile changed after the ask (a sync from another device): the server would book the one that does not play.
      // Without this seat's checkpoints it books nobody.
      const asked = askedFor.get(t);
      if (asked !== undefined && asked !== deps.profile()) { log.warn(`match ticket ${t.id}: asked for another profile, not verified`); return null; }
      return t;
    },
  };
  return seats;
}
