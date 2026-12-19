import { describe, expect, it, vi } from 'vitest';
import { createLocalTickets } from '../../../src/app/local-tickets';
import type { TicketClient } from '../../../src/app/online/match-ticket';

const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const frames = [[idle, idle]] as [typeof idle, typeof idle][];
const tick = () => new Promise<void>(r => setTimeout(r, 0));

/** A client whose upload always fails the way a lost network does, so the log is handed over for the result queue. */
function rig() {
  const unsent = vi.fn(), settled = vi.fn(), submit = vi.fn(async () => ({ ok: false as const, status: 503, error: 'busy', reason: null, retryAfterMs: null }));
  const client = { usable: () => true, submit } as unknown as TicketClient;
  const tickets = createLocalTickets({ client, now: () => 0, declared: () => { throw new Error('no claim'); }, account: () => 'acc-b', log: { info: () => {}, warn: () => {} }, unsent, settled });
  return { tickets, unsent, settled, submit };
}

describe('a ticket taken up again after a reload (#2407)', () => {
  it('uploads the continued match and hands a lost log over under the account that took the ticket', async () => {
    const r = rig();
    r.tickets.restore('t9', { account: 'acc-a', profiles: ['p0', null], expiresAt: 77, career: { profileId: 'p0', opponentId: 'boss' } });
    r.tickets.ended({ id: 't9', frames, checksum: 7 });
    await tick();
    expect(r.submit).toHaveBeenCalledTimes(1);
    expect(r.unsent).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'acc-a', ticketId: 't9', participants: [{ profileId: 'p0', side: 0 }], expiresAt: 77, career: { profileId: 'p0', opponentId: 'boss' } }));
  });

  it('hands nothing over for a ticket nobody restored: the account of the take is unknown', async () => {
    const r = rig();
    r.tickets.ended({ id: 't9', frames, checksum: 7 });
    await tick();
    expect(r.unsent).not.toHaveBeenCalled();
  });

  it('reads back what it holds and forgets it once the match ended', async () => {
    const r = rig();
    expect(r.tickets.takenOf('t9')).toBeNull();
    r.tickets.restore('t9', { account: 'acc-a', profiles: ['p0', null], expiresAt: 77 });
    expect(r.tickets.takenOf('t9')).toEqual({ account: 'acc-a', profiles: ['p0', null], expiresAt: 77 });
    r.tickets.ended({ id: 't9', frames, checksum: 7 });
    expect(r.tickets.takenOf('t9')).toBeNull();
  });
});
