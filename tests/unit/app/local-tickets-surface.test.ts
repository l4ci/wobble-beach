import { expect, it } from 'vitest';
import { createLocalTickets } from '../../../src/app/local-tickets';

it('exposes only the local match lifecycle operations production uses', () => {
  const tickets = createLocalTickets({
    client: null, now: () => 0, declared: () => { throw new Error('guest has no claim'); },
    account: () => null, log: { info: () => {}, warn: () => {} },
  });
  expect(Object.keys(tickets).sort()).toEqual(['ended', 'onlinePlayed', 'primeTournament', 'register', 'restore', 'start', 'takenOf']);
});
