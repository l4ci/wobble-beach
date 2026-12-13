import { describe, expect, it, vi } from 'vitest';
import type { MatchPublicIdVerdict } from '@wobble/shared/protocol';
import { createPeerPublicId } from '../../../src/app/online/peer-public-id';
import type { Reply, TicketClient } from '../../../src/app/online/match-ticket';

// #2370: the other seat's hello public id reaches a replay only once the server confirmed it for that seat's account.
const OWN = 'AbCdEfGhIjKlMnOpQrSt_-', FOREIGN = 'ZyXwVuTsRqPoNmLkJiHg-_';
const ok = (confirmed: boolean): Reply<MatchPublicIdVerdict> => ({ ok: true, status: 200, body: { confirmed } });
const client = (answer: (id: string, publicId: string) => Promise<Reply<MatchPublicIdVerdict>>) =>
  ({ publicId: vi.fn((id: string, c: { publicId: string }) => answer(id, c.publicId)) }) satisfies Pick<TicketClient, 'publicId'>;

describe('the peer public id (#2370)', () => {
  it('is the claim once the server confirms it for the ticket', async () => {
    const c = client(() => Promise.resolve(ok(true))), peer = createPeerPublicId(c);
    const asked = peer.check('T1', OWN);
    expect(peer.confirmed(), 'nothing before the answer').toBeNull();
    await asked;
    expect(c.publicId).toHaveBeenCalledWith('T1', { publicId: OWN });
    expect(peer.confirmed()).toBe(OWN);
  });

  it('stays null for a foreign or unknown id the server does not confirm', async () => {
    const peer = createPeerPublicId(client(() => Promise.resolve(ok(false))));
    await peer.check('T1', FOREIGN);
    expect(peer.confirmed()).toBeNull();
  });

  it('stays null when the server cannot answer, or the request throws', async () => {
    const failed = createPeerPublicId(client(() => Promise.resolve({ ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null })));
    await failed.check('T1', OWN);
    expect(failed.confirmed()).toBeNull();
    const thrown = createPeerPublicId(client(() => Promise.reject(new Error('boom'))));
    await thrown.check('T1', OWN);
    expect(thrown.confirmed()).toBeNull();
  });

  it('asks nothing without a ticket, a claim or a client: the name stays unlinked', async () => {
    const c = client(() => Promise.resolve(ok(true))), peer = createPeerPublicId(c);
    await peer.check(null, OWN);
    await peer.check('T1', undefined);
    expect(c.publicId).not.toHaveBeenCalled();
    expect(peer.confirmed()).toBeNull();
    const none = createPeerPublicId(null);
    await none.check('T1', OWN);
    expect(none.confirmed()).toBeNull();
  });

  it('a new match forgets the last confirmation, and a late answer of the old match lands nowhere', async () => {
    let answerOld!: (r: Reply<MatchPublicIdVerdict>) => void;
    const c = client(id => (id === 'OLD' ? new Promise(resolve => { answerOld = resolve; }) : Promise.resolve(ok(true))));
    const peer = createPeerPublicId(c);
    await peer.check('FIRST', OWN);
    expect(peer.confirmed()).toBe(OWN);
    const old = peer.check('OLD', FOREIGN);
    expect(peer.confirmed(), 'a new check forgets the earlier match').toBeNull();
    const fresh = peer.check(null, undefined);
    answerOld(ok(true));
    await Promise.all([old, fresh]);
    expect(peer.confirmed()).toBeNull();
  });
});
