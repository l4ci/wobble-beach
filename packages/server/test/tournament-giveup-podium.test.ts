import { describe, expect, it } from 'vitest';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import type { StoredTicket } from '../src/match-store';
import { decideRegistration, PODIUM_MIN_WINS, type RegistrationState, type StoredBracket } from '../src/tournaments';

// Maintainer decision on #2410 (2026-12-18): a match won by the other player's give-up lets the stayer advance, so the bracket can
// end, but it does not count toward the won matches the podium award needs. Decided in one place for both stores.
const ACCOUNT = 'acc', PROFILE = 'p1';
const bracketOf = (players: number): StoredBracket => ({ id: 'br', accountId: ACCOUNT, format: 'single', players, issuedAt: 0, paid: null });

/** A settled local tournament ticket of the bracket with the profile on seat 0; `giveUp`: the other seat gave up, `lost`: seat 1 won. */
function ticket(n: number, o: { giveUp?: boolean; lost?: boolean } = {}): StoredTicket {
  return {
    id: `t${n}`, accountId: ACCOUNT, mode: 'tournament', version: `sim-1.economy-${ECONOMY_VERSION}`, bracketId: 'br', rules: { custom: { on: false, points: 15 } },
    profileId: PROFILE, opponentAccountId: null, opponentProfileId: null, status: 'settled', issuedAt: n + 1,
    result: { winner: o.lost ? 1 : 0, ending: o.giveUp ? 'giveup' : 'finish' },
  } as unknown as StoredTicket;
}
function decide(players: number, tickets: StoredTicket[]) {
  const state: RegistrationState = { holdsProfile: true, bracket: bracketOf(players), tickets: new Map(tickets.map(t => [t.id, t])), bracketTickets: tickets, startMarkSince: 0 };
  return decideRegistration(ACCOUNT, { profileId: PROFILE, bracketId: 'br', matches: tickets.map(t => ({ ticketId: t.id, winnerSide: (t.result as { winner: 0 | 1 }).winner })) }, state).kind;
}

describe('decideRegistration with give-ups (#2410)', () => {
  it('the minimum is two won matches', () => { expect(PODIUM_MIN_WINS).toBe(2); });
  it('books a path won at the end, as before', () => {
    expect(decide(4, [ticket(0), ticket(1)])).toBe('book');
  });
  it('two give-up wins and no real win: refused, nothing booked', () => {
    expect(decide(4, [ticket(0, { giveUp: true }), ticket(1, { giveUp: true })])).toBe('refused');
  });
  it('one give-up win and one real win: refused', () => {
    expect(decide(4, [ticket(0, { giveUp: true }), ticket(1)])).toBe('refused');
    expect(decide(4, [ticket(0), ticket(1, { giveUp: true })])).toBe('refused');
  });
  it('one give-up win and two real wins: booked, the give-up match counts for the path only', () => {
    expect(decide(8, [ticket(0, { giveUp: true }), ticket(1), ticket(2)])).toBe('book');
    expect(decide(8, [ticket(0), ticket(1), ticket(2, { giveUp: true })])).toBe('book');
  });
  it('a lost give-up (the profile gave up) is a loss on the path, as any loss', () => {
    expect(decide(4, [ticket(0, { giveUp: true, lost: true }), ticket(1), ticket(2)])).toBe('refused');
  });
});
