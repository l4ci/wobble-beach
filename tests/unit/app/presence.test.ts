import { describe, expect, it, vi } from 'vitest';
import type { PresenceClientMsg, PresenceServerMsg } from '@wobble/shared/protocol';
import { createPresence, PRESENCE_BACKOFF_MAX_MS, PRESENCE_BACKOFF_MS, PRESENCE_PASSES_PER_MINUTE, type PresenceDeps } from '../../../src/app/presence';
import type { PresenceSocket } from '../../../src/net/presence';
import type { AccountReply } from '../../../src/app/account-request';
import { createFriends } from '../../../src/app/friends';
import { memoryAccount, replyOf as reply } from './memory-account';

const ID = 'AbCdEfGhIjKlMnOpQrStUv';

/** A socket double: `open()` fires the open listeners, `server()` a message, `drop()` the close. */
function fakeSocket() {
  const sent: PresenceClientMsg[] = [];
  const opens: (() => void)[] = [], messages: ((m: PresenceServerMsg) => void)[] = [], closes: (() => void)[] = [];
  let closed = false;
  const socket: PresenceSocket = {
    send: m => { sent.push(m); }, onOpen: cb => { opens.push(cb); }, onMessage: cb => { messages.push(cb); },
    onClose: cb => { closes.push(cb); }, close: () => { closed = true; },
  };
  return { socket, sent, closed: () => closed, open: () => opens.forEach(f => f()), server: (m: PresenceServerMsg) => messages.forEach(f => f(m)), drop: () => closes.forEach(f => f()) };
}

/** One browser: the clock and the storage outlive a reload (`reload()` builds a fresh service on them). */
function browser() {
  const data = new Map<string, string>();
  const kv: PresenceDeps['kv'] = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); } };
  return { kv, clock: { now: 0 } };
}

function setup(answer: () => AccountReply = () => reply(201, { pass: 'pass-1', expiresAt: 9 }), at = browser(), realFriends?: PresenceDeps['friends']) {
  let signedIn = true, visible = true, published = false;
  const m = memoryAccount(answer);
  const sockets: ReturnType<typeof fakeSocket>[] = [];
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  let nextTimer = 0;
  const friends = { setOwnPresence: vi.fn(), setPresence: vi.fn(), clearPresence: vi.fn(), refresh: vi.fn(async () => {}), setMatch: vi.fn() };
  const svc = createPresence({
    api: m.api, signedIn: () => signedIn, visible: () => visible, published: () => published, friends: realFriends ?? friends, random: () => 1,
    open: () => { const s = fakeSocket(); sockets.push(s); return s.socket; },
    setTimeout: (fn, ms) => { const id = nextTimer++; timers.push({ fn, ms, id }); return id; },
    clearTimeout: id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); },
    now: () => at.clock.now, kv: at.kv,
  });
  const flush = () => new Promise(r => setTimeout(r, 0));
  /** Fires the next timer after its delay has passed on the clock. */
  const fire = () => { const t = timers.shift()!; at.clock.now += t.ms; t.fn(); return t.ms; };
  return { svc, m, sockets, timers, friends, flush, fire, at, hide: () => { visible = false; }, show: () => { visible = true; }, signOut: () => { signedIn = false; }, publish: () => { published = true; } };
}

describe('2892 invitations to a tournament over the presence socket', () => {
  const invite = { t: 'tour-invite', publicId: ID, room: 'RoomToken0000000000001' } as const;
  it('sends none before the server names the feature, and asks again after a reconnect', async () => {
    const w = setup(), heard: string[] = [];
    w.svc.subscribe({ challenge: () => { heard.push('challenge'); }, connected() {}, invite: m => { heard.push(m.t); } });
    w.svc.update(); await w.flush(); w.sockets[0]!.open();
    expect(w.svc.sendInvite(invite)).toBe(false); expect(w.sockets[0]!.sent.map(m => m.t)).toEqual(['hello']);
    w.sockets[0]!.server({ t: 'tour-invites' });
    expect(w.svc.sendInvite(invite)).toBe(true); expect(w.sockets[0]!.sent.at(-1)).toEqual(invite);
    w.sockets[0]!.server({ t: 'tour-invite-error', publicId: ID, reason: 'busy' }); expect(heard).toEqual(['tour-invites', 'tour-invite-error']);
    w.sockets[0]!.drop(); expect(w.svc.sendInvite(invite)).toBe(false);
    w.fire(); await w.flush(); w.sockets[1]!.open();
    expect(w.svc.sendInvite(invite)).toBe(false);
  });
});

describe('2327 presence service', () => {
  it('updates and clears the real own-account store without another friends read or stale socket writes', async () => {
    const api = memoryAccount(() => reply(200, { friends: [], incoming: [], outgoing: [], allowRequests: true, showStatus: true }));
    const changed = vi.fn();
    const friends = createFriends({ api: api.api, signedIn: () => true, changed, now: () => 0 });
    await friends.refresh();
    const s = setup(undefined, undefined, friends), challenge = vi.fn();
    s.svc.subscribe({ challenge, connected: () => {} });
    s.svc.update(); await s.flush();
    const first = s.sockets[0]!; first.open();
    first.server({ t: 'self-state', state: 'match', showStatus: false });
    expect(friends.view().ownPresence).toEqual({ state: 'match', showStatus: false });
    expect(friends.view().reply?.showStatus).toBe(false);
    expect(api.requests).toHaveLength(1);
    expect(challenge).not.toHaveBeenCalled();
    first.drop();
    expect(friends.view().ownPresence).toBeUndefined();
    first.server({ t: 'self-state', state: 'online', showStatus: true });
    expect(friends.view().ownPresence).toBeUndefined();
    s.fire(); await s.flush();
    const second = s.sockets[1]!; second.open();
    second.server({ t: 'self-state', state: 'online', showStatus: false });
    expect(friends.view().ownPresence).toEqual({ state: 'online', showStatus: false });
    s.svc.reset();
    expect(friends.view().ownPresence).toBeUndefined();
    second.server({ t: 'self-state', state: 'match', showStatus: false });
    expect(friends.view().ownPresence).toBeUndefined();
    expect(api.requests).toHaveLength(1);
    expect(s.m.requests).toHaveLength(3); // Existing pass path only: initial, dropped socket, explicit identity reset.
  });

  it('hands on the match of a friend and its own pass for watching, and takes the pass back when the page hides or the player signs out (#2895)', async () => {
    const s = setup(), watchPass = vi.fn();
    s.svc.subscribe({ challenge: () => {}, connected: () => {}, watchPass });
    s.svc.update(); await s.flush(); s.sockets[0]!.open();
    s.sockets[0]!.server({ t: 'watch-pass', pass: 'w1' }); s.sockets[0]!.server({ t: 'friend-match', publicId: ID, match: { id: 'm1', sim: 7 } });
    expect(s.friends.setMatch.mock.calls).toEqual([[ID, { id: 'm1', sim: 7 }]]);
    s.sockets[0]!.drop(); expect(watchPass.mock.calls, 'a short break changes nothing here').toEqual([['w1']]);
    s.fire(); await s.flush(); s.sockets[1]!.open(); s.sockets[1]!.server({ t: 'watch-pass', pass: 'w2' });
    s.signOut(); s.svc.update();
    expect(watchPass.mock.calls).toEqual([['w1'], ['w2'], [null]]);
  });
  it('names the seat of a watched match at most twice to a server that ends the connection over it', async () => {
    const s = setup();
    s.svc.update(); await s.flush(); s.svc.match(true); s.svc.watchSeat('seat-1');
    for (let i = 0; i < 5; i++) { s.sockets[i]!.open(); s.sockets[i]!.drop(); while (s.sockets.length === i + 1) { s.fire(); await s.flush(); } }
    expect(s.sockets.flatMap(x => x.sent).filter(m => m.t === 'watch-seat')).toHaveLength(2);
    s.svc.watchSeat('seat-2'); s.sockets[5]!.open();
    expect(s.sockets[5]!.sent).toContainEqual({ t: 'watch-seat', key: 'seat-2' });
  });
  it('names the seat of a watched match once to a server that answers, which keeps it over a reconnect', async () => {
    const s = setup();
    s.svc.update(); await s.flush(); s.svc.match(true); s.svc.watchSeat('seat-1');
    s.sockets[0]!.open(); s.sockets[0]!.server({ t: 'friends-changed' }); s.sockets[0]!.drop(); s.fire(); await s.flush(); s.sockets[1]!.open();
    expect(s.sockets.map(x => x.sent.filter(m => m.t === 'watch-seat').length)).toEqual([1, 0]);
  });
  it('names the seat of a watched match on the next connection when the first one gave no answer, until the match ends', async () => {
    const s = setup();
    s.svc.update(); await s.flush();
    s.svc.match(true); s.svc.watchSeat('seat-1');
    const seats = (i: number) => s.sockets[i]!.sent.filter(m => m.t === 'watch-seat');
    s.sockets[0]!.sent.length = 0; s.sockets[0]!.open();
    expect(seats(0)).toEqual([{ t: 'watch-seat', key: 'seat-1' }]);
    s.sockets[0]!.drop(); s.fire(); await s.flush(); s.sockets[1]!.open();
    expect(seats(1)).toEqual([{ t: 'watch-seat', key: 'seat-1' }]);
    s.svc.match(false); s.sockets[1]!.drop(); s.fire(); await s.flush(); s.sockets[2]!.open();
    expect(seats(2)).toEqual([]);
  });

  it('routes challenge messages without spending another friends-list read', async () => {
    const challengeMessage = vi.fn();
    const s = setup();
    const observable = s.svc as typeof s.svc & { subscribe?(observer: { challenge: (message: unknown) => void; connected: (ready: boolean) => void }): () => void };
    observable.subscribe?.({ challenge: challengeMessage, connected: () => {} });
    s.svc.update();
    await s.flush();
    s.sockets[0]!.open();
    const message = { t: 'challenge-offer', id: 'challenge-1', publicId: ID, expiresAt: 20_000 };
    s.sockets[0]!.server(message as unknown as PresenceServerMsg);
    expect(s.friends.refresh).not.toHaveBeenCalled();
    expect(challengeMessage).toHaveBeenCalledWith(message);
  });
  it('takes a pass, says hello on open and hands friends states and events on', async () => {
    const s = setup();
    s.svc.update();
    await s.flush();
    expect(s.m.requests).toEqual([{ method: 'POST', path: '/account/presence/pass', body: null }]);
    const sock = s.sockets[0]!;
    sock.open();
    expect(sock.sent).toEqual([{ t: 'hello', pass: 'pass-1', team: true }]);
    sock.server({ t: 'friend-state', publicId: ID, state: 'online' });
    expect(s.friends.setPresence).toHaveBeenCalledWith(ID, 'online');
    sock.server({ t: 'request' });
    sock.server({ t: 'friends-changed' });
    expect(s.friends.refresh).toHaveBeenCalledTimes(2);
    s.svc.update();
    await s.flush();
    expect(s.sockets).toHaveLength(1);
  });

  it('reports a match start and end, and the match again after a reconnect', async () => {
    const s = setup();
    s.svc.update();
    await s.flush();
    s.sockets[0]!.open();
    s.svc.match(true);
    s.svc.match(true);
    s.svc.match(false);
    expect(s.sockets[0]!.sent.slice(1)).toEqual([{ t: 'state', state: 'match' }, { t: 'state', state: 'online' }]);
    s.svc.match(true);
    s.sockets[0]!.drop();
    s.fire();
    await s.flush();
    s.sockets[1]!.open();
    expect(s.sockets[1]!.sent).toEqual([{ t: 'hello', pass: 'pass-1', team: true }, { t: 'state', state: 'match' }]);
  });

  it('reconnects with doubling backoff up to the cap, and resets it after an open', async () => {
    const s = setup(() => reply(503, {}));
    s.svc.update();
    const delays: number[] = [];
    // A minute between attempts keeps the per-minute cap out of the way: this is the doubling alone.
    for (let i = 0; i < 8; i++) { await s.flush(); s.at.clock.now += 60_000; delays.push(s.fire()); }
    expect(delays).toEqual([1, 2, 4, 8, 16, 30, 30, 30].map(n => Math.min(PRESENCE_BACKOFF_MAX_MS, n * PRESENCE_BACKOFF_MS)));
  });

  for (const status of [429, 503]) it(`waits at least the Retry-After of a refused pass (${status})`, async () => {
    const s = setup(() => reply(status, {}, 20_000));
    s.svc.update();
    await s.flush();
    expect(s.timers.map(t => t.ms)).toEqual([20_000]);
    s.fire();
    await s.flush();
    expect(s.m.requests).toHaveLength(2);
  });

  it('closes when the page hides or the player signs out, and clears the friends states', async () => {
    const s = setup();
    s.svc.update();
    await s.flush();
    s.hide();
    s.svc.update();
    expect(s.sockets[0]!.closed()).toBe(true);
    expect(s.friends.clearPresence).toHaveBeenCalled();
    s.show();
    s.svc.update();
    await s.flush();
    expect(s.sockets).toHaveLength(2);
    s.signOut();
    s.svc.update();
    expect(s.sockets[1]!.closed()).toBe(true);
  });

  it('connects when the first publish finishes while a no-entry pass reply is in flight', async () => {
    let calls = 0;
    const s = setup(() => ++calls === 1 ? reply(409, { error: 'no-entry' }) : reply(201, { pass: 'published', expiresAt: 9 }));
    s.svc.update();
    s.publish();
    s.svc.update(); // The publish notification arrives while the first pass is still pending.
    await s.flush();
    expect(s.sockets).toHaveLength(1);
    expect(s.m.requests).toHaveLength(2);
    expect(s.timers).toEqual([]);
  });

  it('an account without a published entry (409) asks again only after its first publish, not on every board change', async () => {
    const s = setup(() => reply(409, { error: 'no-entry' }));
    s.svc.update();
    await s.flush();
    expect(s.timers).toEqual([]);
    expect(s.sockets).toEqual([]);
    for (let i = 0; i < 5; i++) { s.svc.update(); await s.flush(); }   // board changes without a publish
    expect(s.m.requests).toHaveLength(1);
    s.publish();
    s.svc.update();
    await s.flush();
    expect(s.m.requests).toHaveLength(2);
    for (let i = 0; i < 5; i++) { s.svc.update(); await s.flush(); }   // still refused after the publish: no loop on board changes
    expect(s.m.requests).toHaveLength(2);
    s.svc.reset();   // another account
    await s.flush();
    expect(s.m.requests).toHaveLength(3);
  });

  it('keeps the backoff of a blocked socket across a reload', async () => {
    const at = browser();
    const first = setup(undefined, at);
    first.svc.update();
    for (let i = 0; i < 3; i++) { await first.flush(); first.sockets.at(-1)!.drop(); if (i < 2) first.fire(); }   // handshakes fail: 1, 2, 4 s
    expect(first.timers.map(t => t.ms)).toEqual([4 * PRESENCE_BACKOFF_MS]);
    at.clock.now += 1_000;   // the page reloads one second later
    const second = setup(undefined, at);
    second.svc.update();
    await second.flush();
    expect(second.m.requests).toEqual([]);
    expect(second.timers.map(t => t.ms)).toEqual([3 * PRESENCE_BACKOFF_MS]);
    second.fire();
    await second.flush();
    expect(second.m.requests).toHaveLength(1);
  });

  it('a successful open clears the stored backoff', async () => {
    const at = browser();
    const first = setup(undefined, at);
    first.svc.update();
    await first.flush(); first.sockets[0]!.drop(); first.fire();
    await first.flush(); first.sockets[1]!.open();
    const second = setup(undefined, at);
    second.svc.update();
    await second.flush();
    expect(second.m.requests).toHaveLength(1);
  });

  for (const [name, answer] of [['no entry (409)', () => reply(409, { error: 'no-entry' })], ['a blocked socket', undefined]] as const) {
    it(`asks for at most ${PRESENCE_PASSES_PER_MINUTE} passes in any minute with ${name} in a reload loop`, async () => {
      const at = browser(), times: number[] = [];
      for (let reload = 0; reload < 300; reload++) {   // a reload every second for five minutes
        const s = setup(answer, at);
        s.svc.update();
        await s.flush();
        times.push(...s.m.requests.map(() => at.clock.now));
        s.sockets.at(-1)?.drop();
        at.clock.now += 1_000;
      }
      const worst = Math.max(...times.map(t => times.filter(u => u >= t && u < t + 60_000).length));
      expect(worst).toBeLessThanOrEqual(PRESENCE_PASSES_PER_MINUTE);
      expect(times.length).toBeGreaterThan(5);   // it still tries now and then
    });
  }

  it('an identity change closes the old socket and opens a new one', async () => {
    const s = setup();
    s.svc.update();
    await s.flush();
    s.svc.reset();
    await s.flush();
    expect(s.sockets[0]!.closed()).toBe(true);
    expect(s.sockets).toHaveLength(2);
  });
});
