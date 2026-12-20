import { describe, expect, it, vi } from 'vitest';
import { createLocalTickets } from '../../../src/app/local-tickets';
import { matchAwards } from '../../../src/app/settlement';
import type { MatchVerdict } from '@wobble/shared/protocol';
import type { Reply, TicketClient } from '../../../src/app/online/match-ticket';
import { failure } from './ticket-reply';

const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const frames = [[idle, idle]] as [typeof idle, typeof idle][];
const tick = () => new Promise<void>(r => setTimeout(r, 0));

/** A client whose upload always fails the way a lost network does, so the log is handed over for the result queue. */
function rig(reply: Reply<MatchVerdict> = failure(503, 'busy'), account = 'acc-b') {
  const unsent = vi.fn(), settled = vi.fn(), refused = vi.fn(), submit = vi.fn(async () => reply);
  const client = { usable: () => true, submit } as unknown as TicketClient;
  const tickets = createLocalTickets({ client, now: () => 0, declared: () => { throw new Error('no claim'); }, account: () => account, log: { info: () => {}, warn: () => {} }, unsent: { awards: () => matchAwards({ matchIdentity: 1 }), queue: unsent }, settled, refused });
  return { tickets, unsent, settled, refused, submit };
}

describe('a ticket taken up again after a reload (#2407)', () => {
  it('uploads the continued match and hands a lost log over under the account that took the ticket', async () => {
    const r = rig();
    r.tickets.restore('t9', { account: 'acc-a', profiles: ['p0', null], expiresAt: 77, career: { profileId: 'p0', opponentId: 'boss' } });
    r.tickets.ended({ id: 't9', frames, checksum: 7 });
    await tick();
    expect(r.submit).toHaveBeenCalledTimes(1);
    expect(r.unsent).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'acc-a', ticketId: 't9', participants: [{ profileId: 'p0', estimate: { gold: 0, xp: 0 } }], expiresAt: 77, career: { profileId: 'p0', opponentId: 'boss' } }));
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

  it('marks the give-up of a continued match as one the server still takes late; its finished log is not (#2683)', async () => {
    const r = rig();
    for (const giveUp of [{ seat: 0 as const }, undefined]) {
      r.tickets.restore('t9', { account: 'acc-a', profiles: ['p0', null], expiresAt: 77 });
      r.tickets.ended({ id: 't9', frames, checksum: 7, ...(giveUp ? { giveUp } : {}) });
      await tick();
    }
    expect(r.unsent.mock.calls.map(([e]) => (e as { lateGiveUp?: true }).lateGiveUp)).toEqual([true, undefined]);
  });

  it.each([
    ['a void ticket (a deploy)', failure(409, 'ticket-void')],
    ['an older server', failure(410, 'ticket-expired')],
    ['a rejected log', { ok: true, status: 422, body: { status: 'rejected', reason: 'checksum' } } as Reply<MatchVerdict>],
  ])('tells a give-up the server refuses for good, once: %s (#2683)', async (_name, reply) => {
    const r = rig(reply, 'acc-a');
    r.tickets.restore('t9', { account: 'acc-a', profiles: ['p0', null], expiresAt: 77 });
    r.tickets.ended({ id: 't9', frames, checksum: 7, giveUp: { seat: 0 } });
    await tick();
    expect(r.refused.mock.calls).toEqual([['t9', 'p0']]);
    expect(r.unsent).not.toHaveBeenCalled();
  });

  it('tells no refusal for a lost upload, a finished log or another account (#2683)', async () => {
    const lost = rig(undefined, 'acc-a'), finished = rig(failure(409, 'ticket-void'), 'acc-a'), other = rig(failure(409, 'ticket-void'));
    for (const r of [lost, finished, other]) r.tickets.restore('t9', { account: 'acc-a', profiles: ['p0', null], expiresAt: 77 });
    lost.tickets.ended({ id: 't9', frames, checksum: 7, giveUp: { seat: 0 } });
    finished.tickets.ended({ id: 't9', frames, checksum: 7 });
    other.tickets.ended({ id: 't9', frames, checksum: 7, giveUp: { seat: 0 } });
    await tick();
    for (const r of [lost, finished, other]) expect(r.refused).not.toHaveBeenCalled();
  });
});
