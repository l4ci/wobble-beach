import type { MatchDeclared, MatchTicket, WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { QUICK_RULES, type RuleInputs } from '../../config/rules';
import type { MatchPolicy } from '../../config/match-policy';
import type { HandshakePreview, HandshakeResult } from '../../net/handshake';
import { CANONICAL_VERSION } from '../../profile/canonical-match';
import { ticketRulesAre, type TicketIssuer } from '../ticket-issuer';
import type { SeatLog } from './match-ticket';

export interface SeatTicketDeps {
  /** Null without an account API: no seat ever has a ticket. */
  issuer: TicketIssuer | null;
  /** The ticket routes can be called now (signed in). */
  usable(): boolean;
  /** What this seat claims at match start. */
  declared(): MatchDeclared;
  log: SeatLog;
}

/** The host's ticket for its hello: a ticket, none (the match runs unverified), or `refused` (a ranked room that never runs). */
export type HostTicket = MatchTicket | null | 'refused';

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
  forRankedGuest(ticket: MatchTicket | null, preview: HandshakePreview): MatchTicket | null;
  /** The ticket when it belongs to this match and side; null plays the match unverified. */
  seat(ticket: MatchTicket | null, result: HandshakeResult, side: 0 | 1): MatchTicket | null;
}

export function createSeatTickets(deps: SeatTicketDeps): SeatTickets {
  const { issuer, log } = deps;
  const wanted = (): boolean => !!issuer?.wanted();
  async function issue(rules: RuleInputs, event?: WeeklyEventDescriptor | null): Promise<MatchTicket | null> {
    if (!issuer?.wanted()) return null;
    const got = await issuer.issue({ mode: 'online', rules, declared: deps.declared(),
      ...(event ? { event: { kind: event.kind, catalogVersion: event.catalogVersion, weekId: event.weekId, eventId: event.eventId } } : {}) });
    if (got.kind === 'issued') return got.ticket;
    if (got.kind === 'differs') { log.warn(`match ticket ${got.ticket.id}: differs from the match, not verified`); return null; }
    if (got.failure.status !== 404) log.warn(`match ticket: not issued (${got.failure.why}), the match is not verified`);
    return null;
  }
  /** The server's ranked ticket of a seat: online, frame 0, the seat's side and the rules it plays. */
  const rankedFits = (t: MatchTicket, side: 0 | 1, rules: RuleInputs): boolean =>
    t.side === side && t.mode === 'online' && t.initialFrame === 0 && ticketRulesAre(t.rules, 'online', rules);
  return {
    wanted,
    issue,
    async forHost(policy, rules, event, ranked) {
      // The server re-simulates with the ticket's seed, so the ticket comes before `hello` (#1329).
      if (policy === 'issued') return wanted() ? issue(rules, event) : null;
      const t = await ranked();
      if (t && rankedFits(t, 0, QUICK_RULES)) return t;
      log.warn(`ranked ticket ${t?.id ?? '(none)'}: ${t ? 'not for this seat or these rules' : 'did not come'}, the room never runs`);
      return 'refused';
    },
    async forGuest(preview) {
      const id = preview.ticket;
      if (id === undefined || !issuer || !deps.usable()) return null;
      const got = await issuer.join({ version: CANONICAL_VERSION, declared: deps.declared() }, { id, seed: preview.seed, rules: preview.rules });
      if (got.kind === 'failed') { log.warn(`match ticket ${id}: not joined (${got.failure.why}), the match is not verified`); return null; }
      if (got.kind === 'differs') { log.warn(`match ticket ${id}: differs from the host's hello, the match is not verified`); return null; }
      return got.ticket;
    },
    forRankedGuest(t, preview) {
      if (t && rankedFits(t, 1, preview.rules) && t.id === preview.ticket && t.seed === preview.seed && ticketRulesAre(t.rules, 'online', QUICK_RULES)) return t;
      log.warn(`ranked ticket ${t?.id ?? '(none)'}: ${t ? 'differs from the host\'s hello' : 'did not come'}, the pairing is dropped`);
      return null;
    },
    seat(t, result, side) {
      if (!t) return null;
      if (t.side !== side || t.seed !== result.seed) { log.warn(`match ticket ${t.id}: not this match, not verified`); return null; }
      return t;
    },
  };
}
