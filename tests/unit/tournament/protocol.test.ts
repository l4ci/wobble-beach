import { describe, expect, it } from 'vitest';
import { ROUTES, isMatchTicketRequest, isTournamentBracket, isTournamentBracketRequest, isTournamentRegistration } from '@wobble/shared/protocol';
import { ticketRequest } from './protocol-fixtures';

// The wire shapes of the server bracket (#1497): the bracket request and reply, the registration that names it, and the ticket
// request that carries it (required for a tournament ticket, forbidden for any other).
describe('tournament bracket shapes', () => {
  it('takes exactly a format and 3 to 64 players', () => {
    for (const ok of [{ format: 'single', players: 3 }, { format: 'double', players: 64 }]) expect(isTournamentBracketRequest(ok)).toBe(true);
    for (const bad of [null, [], {}, { format: 'single' }, { players: 4 }, { format: 'triple', players: 4 }, { format: 'single', players: 2 }, { format: 'single', players: 65 },
      { format: 'single', players: 3.5 }, { format: 'single', players: '4' }, { format: 'single', players: 4, extra: 1 }]) expect(isTournamentBracketRequest(bad)).toBe(false);
  });

  it('answers exactly the id, the format and the size', () => {
    expect(isTournamentBracket({ bracketId: 'AbC_-123', format: 'single', players: 4 })).toBe(true);
    for (const bad of [{ format: 'single', players: 4 }, { bracketId: '', format: 'single', players: 4 }, { bracketId: 'a/b', format: 'single', players: 4 }, { bracketId: 'x'.repeat(65), format: 'single', players: 4 },
      { bracketId: 'a', format: 'single', players: 4, extra: 1 }, { bracketId: 'a', format: 'single', players: 2 }]) expect(isTournamentBracket(bad)).toBe(false);
  });

  it('a registration names the bracket, exactly three keys', () => {
    const m = [{ ticketId: 't1', winnerSide: 0 }];
    expect(isTournamentRegistration({ profileId: 'p1', bracketId: 'br-1', matches: m })).toBe(true);
    for (const bad of [{ profileId: 'p1', matches: m }, { profileId: 'p1', bracketId: 7, matches: m }, { profileId: 'p1', bracketId: 'a b', matches: m }, { profileId: 'p1', bracketId: 'br-1', matches: m, extra: 1 }]) {
      expect(isTournamentRegistration(bad)).toBe(false);
    }
  });

  it('a ticket request carries a bracket id with a tournament ticket only, and a tournament ticket needs one', () => {
    const t = ticketRequest('tournament'), bot = ticketRequest('bot'), two = ticketRequest('2p');
    expect(isMatchTicketRequest({ ...t, profiles: ['p1', null], bracketId: 'br-1' })).toBe(true);
    expect(isMatchTicketRequest({ ...t, profiles: ['p1', null] })).toBe(false);
    expect(isMatchTicketRequest({ ...t, profiles: ['p1', null], bracketId: '' })).toBe(false);
    expect(isMatchTicketRequest({ ...t, profiles: ['p1', null], bracketId: 'a/b' })).toBe(false);
    expect(isMatchTicketRequest({ ...bot, bracketId: 'br-1' })).toBe(false);
    expect(isMatchTicketRequest({ ...two, profiles: ['p1', null], bracketId: 'br-1' })).toBe(false);
    expect(isMatchTicketRequest({ ...bot })).toBe(true);
    expect(isMatchTicketRequest({ ...two, profiles: ['p1', null] })).toBe(true);
  });

  it('the route table lists the bracket route with its guards', () => {
    expect(ROUTES.tournamentBracket).toMatchObject({ method: 'POST', path: '/account/tournaments/brackets', req: isTournamentBracketRequest, res: isTournamentBracket });
  });
});
