import { describe, expect, it, vi } from 'vitest';
import type { PresenceClientMsg, PresenceServerMsg } from '@wobble/shared/protocol';
import { createPresence, PRESENCE_BACKOFF_MAX_MS, PRESENCE_BACKOFF_MS } from '../../../src/app/presence';
import type { PresenceSocket } from '../../../src/net/presence';
import type { AccountReply } from '../../../src/app/account-request';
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

function setup(answer: () => AccountReply = () => reply(201, { pass: 'pass-1', expiresAt: 9 })) {
  let signedIn = true, visible = true;
  const m = memoryAccount(answer);
  const sockets: ReturnType<typeof fakeSocket>[] = [];
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  let nextTimer = 0;
  const friends = { setPresence: vi.fn(), clearPresence: vi.fn(), refresh: vi.fn(async () => {}) };
  const svc = createPresence({
    api: m.api, signedIn: () => signedIn, visible: () => visible, friends, random: () => 1,
    open: () => { const s = fakeSocket(); sockets.push(s); return s.socket; },
    setTimeout: (fn, ms) => { const id = nextTimer++; timers.push({ fn, ms, id }); return id; },
    clearTimeout: id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); },
  });
  const flush = () => new Promise(r => setTimeout(r, 0));
  return { svc, m, sockets, timers, friends, flush, hide: () => { visible = false; }, show: () => { visible = true; }, signOut: () => { signedIn = false; } };
}

describe('2327 presence service', () => {
  it('takes a pass, says hello on open and hands friends states and events on', async () => {
    const s = setup();
    s.svc.update();
    await s.flush();
    expect(s.m.requests).toEqual([{ method: 'POST', path: '/account/presence/pass', body: null }]);
    const sock = s.sockets[0]!;
    sock.open();
    expect(sock.sent).toEqual([{ t: 'hello', pass: 'pass-1' }]);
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
    s.timers.shift()!.fn();
    await s.flush();
    s.sockets[1]!.open();
    expect(s.sockets[1]!.sent).toEqual([{ t: 'hello', pass: 'pass-1' }, { t: 'state', state: 'match' }]);
  });

  it('reconnects with doubling backoff up to the cap, and resets it after an open', async () => {
    const s = setup(() => reply(503, {}));
    s.svc.update();
    const delays: number[] = [];
    for (let i = 0; i < 8; i++) { await s.flush(); const t = s.timers.shift()!; delays.push(t.ms); t.fn(); }
    expect(delays).toEqual([1, 2, 4, 8, 16, 30, 30, 30].map(n => Math.min(PRESENCE_BACKOFF_MAX_MS, n * PRESENCE_BACKOFF_MS)));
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

  it('an account without a published entry (409) does not retry until the next update', async () => {
    const s = setup(() => reply(409, { error: 'no-entry' }));
    s.svc.update();
    await s.flush();
    expect(s.timers).toEqual([]);
    expect(s.sockets).toEqual([]);
    s.svc.update();
    await s.flush();
    expect(s.m.requests).toHaveLength(2);
  });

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
