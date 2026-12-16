import { describe, expect, it, vi } from 'vitest';
import type { ChallengeClientMsg } from '@wobble/shared/protocol';
import { createChallenges } from '../../../src/app/challenges';
import type { FriendsView } from '../../../src/ui/contracts/friends';

const ID = 'AbCdEfGhIjKlMnOpQrStUv';
function rig() {
  let now = 100, busy = false, signedIn = true, visible = true;
  const view: FriendsView = { status: 'ready', reply: { friends: [{ publicId: ID, name: 'Ada', country: 'DE', level: 2, look: null, score: { won: 0, lost: 0 } }], incoming: [], outgoing: [], allowRequests: true, showStatus: true }, pending: [], presence: { [ID]: 'online' } };
  const sent: ChallengeClientMsg[] = [];
  const start = vi.fn(), changed = vi.fn();
  const service = createChallenges({ friends: () => view, signedIn: () => signedIn, visible: () => visible, inMatch: () => busy, now: () => now, send: m => { sent.push(m); return true; }, changed, start });
  const offer = () => service.receive({ t: 'challenge-offer', id: 'offer-1', publicId: ID, expiresAt: 1_020_000, serverTime: 1_000_000 });
  const pending = () => service.receive({ t: 'challenge-pending', id: 'send-1', publicId: ID, expiresAt: 1_020_000, serverTime: 1_000_000 });
  return { service, view, sent, start, changed, offer, pending, advance: (ms: number) => { now += ms; service.update(); }, busy: (v = true) => { busy = v; }, signOut: () => { signedIn = false; }, hide: () => { visible = false; } };
}

describe('2328 standard friend challenges', () => {
  it('only enables online friends while our shown, connected account is outside a match', () => {
    const r = rig();
    expect(r.service.canChallenge(ID)).toBe(false);
    r.service.connected(true);
    expect(r.service.canChallenge(ID)).toBe(true);
    expect(r.service.canChallenge('stranger')).toBe(false);
    Object.assign(r.view, { presence: { [ID]: 'match' } });
    expect(r.service.canChallenge(ID)).toBe(false);
    Object.assign(r.view, { presence: { [ID]: 'online' } });
    Object.assign(r.view.reply!, { showStatus: false });
    expect(r.service.canChallenge(ID)).toBe(false);
    Object.assign(r.view.reply!, { showStatus: true });
    r.busy();
    expect(r.service.canChallenge(ID)).toBe(false);
  });
  it('sends once, waits for its server id and cancels without another account read', () => {
    const r = rig(); r.service.connected(true);
    r.service.send(ID); r.service.send(ID);
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID }]);
    expect(r.service.view()).toEqual({ state: 'sending', name: 'Ada', seconds: 20 });
    r.pending();
    expect(r.service.view().state).toBe('waiting');
    r.service.cancel();
    expect(r.sent.at(-1)).toEqual({ t: 'challenge-cancel', id: 'send-1' });
    r.service.receive({ t: 'challenge-ended', id: 'send-1', reason: 'cancelled' });
    expect(r.service.view().state).toBe('cancelled');
  });
  it('uses the server duration despite wall-clock skew and removes the prompt after 20000ms', () => {
    const r = rig(); r.service.connected(true); r.offer();
    expect(r.service.view()).toEqual({ state: 'incoming', name: 'Ada', seconds: 20 });
    r.advance(19_999);
    expect(r.service.view().state).toBe('incoming');
    expect(r.service.view().seconds).toBe(1);
    r.advance(1);
    expect(r.service.view().state).toBe('no-answer');
  });
  it('starts the assigned unranked room once after accepting and ignores a repeated acceptance', () => {
    const r = rig(); r.service.connected(true); r.offer();
    r.service.accept(); r.service.accept();
    expect(r.sent).toEqual([{ t: 'challenge-answer', id: 'offer-1', accept: true }]);
    const accepted = { t: 'challenge-accepted' as const, id: 'offer-1', code: 'ABCD', role: 'guest' as const, seat: 'fake-seat-1' };
    r.service.receive(accepted); r.service.receive(accepted);
    expect(r.start).toHaveBeenCalledOnce();
    expect(r.start).toHaveBeenCalledWith({ code: 'ABCD', role: 'guest', seat: 'fake-seat-1' });
  });
  it('never accepts into a match after local busy, disconnect or an identity reset', () => {
    const r = rig(); r.service.connected(true); r.offer();
    r.busy(); r.service.update();
    r.service.receive({ t: 'challenge-accepted', id: 'offer-1', code: 'ABCD', role: 'guest', seat: 'fake-seat-1' });
    expect(r.start).not.toHaveBeenCalled();
    r.busy(false); r.service.connected(false);
    expect(r.service.canChallenge(ID)).toBe(false);
    r.service.reset(); r.offer();
    expect(r.service.view().state).toBe('idle');
  });
  it.each(['busy', 'unavailable'] as const)('shows a clear %s outcome after a stale enabled button is refused', reason => {
    const r = rig(); r.service.connected(true);
    // Another device's status is unknown locally; the authoritative server still refuses the send.
    expect(r.service.canChallenge(ID)).toBe(true);
    r.service.send(ID);
    r.service.receive({ t: 'challenge-error', reason });
    expect(r.service.view()).toEqual({ state: reason, name: 'Ada', seconds: 0 });
    expect(r.sent).toHaveLength(1);
  });
  it('remembers cancellation before the server allocates the challenge id', () => {
    const r = rig(); r.service.connected(true); r.service.send(ID); r.service.cancel(); r.pending();
    expect(r.sent).toEqual([{ t: 'challenge-send', publicId: ID }, { t: 'challenge-cancel', id: 'send-1' }]);
  });
});
