import { weeklyEventAt } from '@wobble/shared/protocol';
import { loadLang, setLang } from '../../../src/i18n';
import { createFxState } from '../../../src/fx/state';
import type { Cosmetics } from '../../../src/net/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOnlineService, failureOf, TICKET_DEADLINE_MS, type OnlineService, type OnlineDeps } from '../../../src/app/online-service';
import { RECONNECT_MS } from '../../../src/config/net';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { createAppState, type AppState } from '../../../src/game/state';
import { isPlaytest, PLAYTEST_RULES, playtestRules } from '../../../src/game/playtest';
import { MOVE_NUMBERS } from '../../../src/config/moves';
import { MOVE_NUMBER_NAMES } from '@wobble/shared/protocol';
import { onlineTeam } from '../../../src/config/team';
import { waitingRoom } from '../../../src/app/challenges';
import { MOVES } from '../../../src/sim/moves';
import { TEAM as TEAM_CODE } from '../../../src/sim/team';
import { installTeam } from '../../../src/sim/tower-port';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { seededRng } from '../../../src/sim/rng';
import { ConnectError, type ConnectOptions, type PeerLink } from '../../../src/net/webrtc';
import type { NetMsg } from '../../../src/net/protocol';
import { onlineMatch } from '../../../src/game/online-match';
import { onlineSky } from '../../../src/game/session';
import { onlineMatchLog } from '../../../src/game/online-log';
import { QUICK_START_MS } from '../../../src/app/online/quick-match';
import { createTicketClient, type SeatTimers, type TicketClient } from '../../../src/app/online/match-ticket';
import { memoryAccount, replyOf } from './memory-account';
import { fakeLink as fakeChannelLink, handChannel } from '../net/fake-channel';
import { connectingSignaling, fakeSignaling, type FakeSignaling } from '../net/fake-webrtc';

interface Attempt { opts: ConnectOptions; resolve(l: PeerLink): void; reject(e: unknown): void }

/** `fingerprint`: the remote DTLS fingerprint; the same one stands for the same peer across links. */
function fakeLink(fingerprint: string | null = 'sha-256 PEER') {
  const cbs: Array<() => void> = [];
  const closeHistory: Array<() => void> = [];
  const channel = handChannel(), listen = channel.onMessage;
  const subscriptions: Array<ReturnType<typeof vi.fn<() => void>>> = [];
  channel.onMessage = cb => {
    const off = vi.fn(listen(cb));
    subscriptions.push(off);
    return off;
  };
  return {
    channel, subscriptions,
    // Deliberately synchronous, like a transport closing while a transition is running.
    close: vi.fn(() => { for (const cb of cbs.splice(0)) cb(); }),
    onClose(cb: () => void) { cbs.push(cb); closeHistory.push(cb); return () => {}; },
    pairType: (): Promise<'host'> => Promise.resolve('host'),
    path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }),
    onWeak: () => () => {}, heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: fingerprint,
    drop() { for (const cb of cbs.splice(0)) cb(); },
    lateClose() { for (const cb of closeHistory) cb(); },
  };
}

function setup(download: (name: string, text: string) => void = () => {}, profileChannel?: OnlineDeps['profileChannel'], leaving?: OnlineDeps['leaving'], matchCode?: OnlineDeps['matchCode'], extra: Partial<OnlineDeps> = {}) {
  const changed = vi.fn(), startBot = vi.fn();
  const attempts: Attempt[] = [];
  const sockets: FakeSignaling[] = [];
  /** New signalling sockets open at once; false keeps them connecting, as against a server that is down. */
  const signal = { opens: true };
  const app: AppState = createAppState({ createFxState, rng: seededRng(1) });
  const svc: OnlineService = createOnlineService({
    app, profileChannel, leaving, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(2), openMatch() {}, changed, download, startBot, notify() {},
    ...(matchCode ? { matchCode } : {}),
    ...extra,
    net: {
      connectSignaling: () => {
        const s = (signal.opens ? fakeSignaling() : connectingSignaling()), send = s.send;
        s.send = msg => { send(msg); if (msg.t === 'event-info') s.emit({ t: 'event-info', playlist: weeklyEventAt(Date.now()), serverTime: Date.now() }); };   // a live server answers
        sockets.push(s); return s;
      },
      connectPeer: opts => new Promise<PeerLink>((resolve, reject) => { attempts.push({ opts, resolve, reject }); }),
    },
  });
  return { app, svc, attempts, sockets, signal, changed, startBot };
}
const flush = () => vi.advanceTimersByTimeAsync(0);

/** A real guest match, with transport and game observing the same link. */
async function liveGuest() {
  const t = setup();
  t.svc.join('ABCD');
  t.sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
  const link = fakeLink();
  t.attempts[0]!.resolve(link);
  await flush();
  link.channel.deliver({ t: 'hello', build: 'b', rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 5, daytime: 'dusk', seasons: ['winter'],  cosmetics: { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo' as const, country: 'XX', level: null } });
  await flush();
  link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
  await flush();
  expect(t.app.session.online.phase).toBe('playing');
  return { ...t, link };
}
async function reconnectingGuest() {
  const t = await liveGuest();
  t.link.drop();
  return t;
}

/** The host committed a scoreless terminal result, but its final commit may have been lost. */
async function terminalHost() {
  const t = setup();
  t.svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
  t.attempts[0]!.opts.onRoom!('ABCD');
  t.sockets[0]!.emit({ t: 'room', code: 'ABCD' });
  const link = fakeLink();
  t.attempts[0]!.resolve(link);
  await flush();
  const hello = link.channel.sent[0] as Extract<NetMsg, { t: 'hello' }>;
  link.channel.deliver({ t: 'welcome', cosmetics: hello.cosmetics });
  for (let n = 0; n < 5; n++) link.channel.deliver({ t: 'pong', n });
  await flush();
  t.svc.start();
  const o = t.app.session.online;
  onlineMatch(t.app).pause('menu');
  const snapshot = link.channel.sent.filter(m => m.t === 'pause-state').at(-1) as Extract<NetMsg, { t: 'pause-state' }>;
  link.channel.deliver({ t: 'pause-state-ack', match: o.seed, rev: snapshot.rev, seq: 0, point: false });
  await vi.advanceTimersByTimeAsync(15_000);
  onlineMatch(t.app).checkDeadlines();
  const prepare = link.channel.sent.filter(m => m.t === 'pause-prepare').at(-1) as Extract<NetMsg, { t: 'pause-prepare' }>;
  expect(prepare).toBeDefined();
  link.channel.deliver({ t: 'pause-accept', match: o.seed, rev: prepare.rev });
  expect(o.phase).toBe('ended');
  expect(o.endReason).toBe('scoreless');
  return { ...t, link, result: prepare.result };
}

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('notifies once for a join transition and once for its terminal failure', async () => {
  const t = setup();
  t.svc.join('ABCD');
  expect(t.changed).toHaveBeenCalledTimes(1);
  expect(t.app.session.online.conn).toMatchObject({ phase: 'connecting', role: 'guest', code: 'ABCD' });
  t.changed.mockClear();
  t.attempts[0]!.reject(new ConnectError('ice-failed'));
  await flush();
  expect(t.changed).toHaveBeenCalledTimes(1);
  expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'no-direct' });
  t.svc.leave();
});

it('announces the local leave while its online match is still available to settlement', async () => {
  const leaving = vi.fn();
  const t = setup(() => {}, undefined, leaving);
  t.svc.join('ABCD');
  const link = fakeLink(); t.attempts[0]!.resolve(link); await flush();
  link.channel.deliver({ t: 'hello', build: 'b', rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 5, daytime: 'dusk', seasons: [], cosmetics: { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null } });
  await flush(); link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 }); await flush();
  t.app.session.match.score = [0, 1];
  leaving.mockImplementation(() => {
    expect(t.app.session.mode).toBe('online');
    expect(t.app.session.online.phase).toBe('playing');
    expect(t.app.session.match.score).toEqual([0, 1]);
  });
  t.svc.leave();
  expect(leaving).toHaveBeenCalledTimes(1);
  expect(t.app.session.online.phase).toBe('idle');
});

it.each([false, true])('requires positive signaling evidence for a scored timeout win (peer left=%s)', async departed => {
  const t = await liveGuest();
  const m = onlineMatch(t.app);
  t.app.session.match.score = [1, 3];
  if (departed) t.sockets[0]!.emit({ t: 'peer-left' });
  t.link.drop();
  await vi.advanceTimersByTimeAsync(RECONNECT_MS);
  const result = m.tick({} as never);
  if (departed) expect(result).toMatchObject([{ kind: 'departure', outcome: { winner: 1 } }]);
  else expect(result).toEqual([]);
  expect(m.view().phase).toBe('ended');
  t.svc.leave();
});

it('does not keep stale departure evidence after the peer returns to signaling', async () => {
  const t = await liveGuest();
  const m = onlineMatch(t.app);
  t.app.session.match.score = [1, 3];
  t.sockets[0]!.emit({ t: 'peer-left' });
  t.sockets[0]!.emit({ t: 'peer-joined' });
  t.link.drop();
  await vi.advanceTimersByTimeAsync(RECONNECT_MS);
  expect(m.tick({} as never)).toEqual([]);
  expect(m.view()).toMatchObject({ phase: 'ended', endReason: 'disconnected', departureEnd: null });
  t.svc.leave();
});

describe('attempt resource ownership', () => {
  it('replacing a guest closes its handshake, socket, link and inbox before a late rejection can affect the next attempt', async () => {
    const { app, svc, attempts, sockets } = setup();
    svc.join('ABCD');
    const old = fakeLink();
    attempts[0]!.resolve(old);
    await flush();
    expect(old.subscriptions).toHaveLength(2); // hello inbox and guest handshake
    const closeSocket = vi.spyOn(sockets[0]!, 'close');
    svc.quick(); // reset without waiting for the closed handshake's Promise rejection
    expect(old.close).toHaveBeenCalledTimes(1);
    expect(sockets[0]!.closeCalled).toBe(true);
    for (const off of old.subscriptions) expect(off).toHaveBeenCalledTimes(1);
    const order = [old.subscriptions[1]!, closeSocket, old.close, old.subscriptions[0]!]
      .map(spy => spy.mock.invocationCallOrder[0]!);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const next = fakeLink();
    attempts[1]!.opts.quick!.onSeat('guest', 'EFGH');
    attempts[1]!.resolve(next);
    await flush();
    old.channel.deliver({ t: 'reject', reason: 'version' });
    sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'host' });
    sockets[0]!.end();
    await flush();
    expect(next.close).not.toHaveBeenCalled();
    expect(sockets[1]!.closeCalled).toBe(false);
    for (const off of next.subscriptions) expect(off).not.toHaveBeenCalled();
    expect(app.session.online.conn).toMatchObject({ role: 'guest', code: 'EFGH', phase: 'connecting', error: null });
    expect(app.session.mode).not.toBe('online');
    svc.leave();
    svc.leave();
    expect(next.close).toHaveBeenCalledTimes(1);
    for (const off of next.subscriptions) expect(off).toHaveBeenCalledTimes(1);
  });

  it('terminal quick failure disposes every guest resource without a fourth try from synchronous close or handshake rejection', async () => {
    const { app, svc, attempts, sockets } = setup();
    svc.quick();
    for (let i = 0; i < 3; i++) {
      attempts[i]!.opts.quick!.onSeat('guest', 'ABCD');
      const link = fakeLink();
      attempts[i]!.resolve(link);
      await flush();
      link.channel.deliver({ t: 'reject', reason: 'version' });
      await flush();
      expect(link.close).toHaveBeenCalledTimes(1);
      expect(sockets[i]!.closeCalled).toBe(true);
      for (const off of link.subscriptions) expect(off).toHaveBeenCalledTimes(1);
    }
    expect(attempts).toHaveLength(3);
    expect(app.session.online.conn).toMatchObject({ phase: 'failed', error: 'version' });
    svc.leave();
  });
});

describe('222 reconnect uses match deadline', () => {
  it('shares the initial TURN cache and attempt guard with reconnects on replacement sockets', async () => {
    const { svc, attempts, sockets, link } = await liveGuest();
    const initial = attempts[0]!.opts;
    expect(initial.turn).toBeDefined();
    initial.turn!.ice = [{ urls: 'turn:relay.test', username: 'cached', credential: 'secret' }];
    sockets[0]!.end();
    link.drop();
    expect(attempts).toHaveLength(2);
    const reconnect = attempts[1]!.opts;
    expect(sockets).toHaveLength(2);
    expect(reconnect.turn).toBe(initial.turn);
    expect(reconnect.iceServers).toBe(initial.iceServers);
    expect(reconnect.isCurrent?.()).toBe(true);
    svc.leave();
    expect(initial.isCurrent?.()).toBe(false);
    expect(reconnect.isCurrent?.()).toBe(false);
  });

  it.each([11_000, 59_499])('retries after %i ms and recovers before the 60-second uncertain deadline', async elapsed => {
    const { app, svc, attempts } = await reconnectingGuest();
    await vi.advanceTimersByTimeAsync(elapsed);
    attempts[1]!.reject(new ConnectError('timeout'));
    await vi.advanceTimersByTimeAsync(500);
    expect(attempts).toHaveLength(3);
    expect(attempts[2]!.opts.timeoutMs).toBe(60_000 - elapsed - 500);
    const recovered = fakeLink();
    attempts[2]!.resolve(recovered);
    await flush();
    expect(app.session.online.phase).toBe('reconnecting');
    recovered.channel.deliver({ t: 'pause-sync', match: app.session.online.seed, seq: 0, reason: null, point: false, serial: 0 });
    expect(app.session.online.phase).toBe('playing');
    expect(app.session.online.connectionAlive).toBe(true);
    expect(recovered.close).not.toHaveBeenCalled();
    svc.leave();
  });

  it.each([60_000, 60_001])('rejects adoption at %i ms without an intervening game tick', async elapsed => {
    const { app, svc, attempts } = await reconnectingGuest();
    await vi.advanceTimersByTimeAsync(elapsed);
    const late = fakeLink();
    attempts[1]!.resolve(late);
    await flush();
    expect(late.close).toHaveBeenCalledTimes(1);
    expect(app.session.online.phase).toBe('ended');
    expect(app.session.online.endReason).toBe('disconnected');
    expect(app.session.online.connectionAlive).toBe(false);
    expect(late.channel.sent.some(m => m.t === 'sync')).toBe(false);
    svc.leave();
  });
});

describe('222 terminal result reconnect', () => {
  it('reconnects an ended match only to replay its committed result', async () => {
    const { app, svc, attempts, link, result } = await terminalHost();
    const o = app.session.online;
    link.drop();
    expect(attempts).toHaveLength(2);
    expect(o.phase).toBe('ended');
    expect(o.connectionAlive).toBe(false);
    svc.rematch();
    expect(o.conn.rematch.mine).toBe(false);
    await vi.advanceTimersByTimeAsync(11_000);
    const replay = fakeLink();
    attempts[1]!.resolve(replay);
    await flush();
    expect(o.phase).toBe('ended');
    expect(o.endReason).toBe('scoreless');
    expect(o.connectionAlive).toBe(true);
    expect(replay.channel.sent).toContainEqual(expect.objectContaining({ t: 'pause-sync', match: o.seed, result }));
    replay.channel.deliver({ t: 'pause-sync', match: o.seed, seq: 0, reason: null, point: false, serial: 0, result: null });
    expect(o.reconnectSince).toBeNull();
    expect(o.phase).toBe('ended');
    expect(o.control?.result).toEqual(result);
    expect(replay.channel.sent.some(m => m.t === 'input')).toBe(false);
    svc.leave();
  });

  it('closes a replay link arriving at the deadline while preserving the committed result', async () => {
    const { app, svc, attempts, link } = await terminalHost();
    const o = app.session.online;
    link.drop();
    expect(attempts).toHaveLength(2);
    const deadline = onlineMatch(app).reconnectDeadline();
    expect(deadline).not.toBeNull();
    await vi.advanceTimersByTimeAsync(deadline! - o.now());
    const late = fakeLink();
    attempts[1]!.resolve(late);
    await flush();
    expect(late.close).toHaveBeenCalledTimes(1);
    expect(o.phase).toBe('ended');
    expect(o.endReason).toBe('scoreless');
    expect(o.connectionAlive).toBe(false);
    expect(late.channel.sent).toEqual([]);
    svc.rematch();
    expect(o.conn.rematch.mine).toBe(false);
    svc.leave();
  });
});

describe('710 a stranger in the freed seat', () => {
  it.each(['sha-256 STRANGER', null])('a guest refuses a relinked peer with fingerprint %s: no seed, no resume, then the original peer gets back in', async print => {
    const { app, svc, attempts } = await reconnectingGuest();
    const o = app.session.online;
    const stranger = fakeLink(print);
    attempts[1]!.resolve(stranger);
    await flush();
    expect(stranger.close).toHaveBeenCalledTimes(1);
    expect(stranger.channel.sent).toEqual([]);
    expect(stranger.subscriptions).toHaveLength(0);
    stranger.channel.deliver({ t: 'pause-sync', match: o.seed, seq: 0, reason: null, point: false, serial: 0 });
    expect(o.phase).toBe('reconnecting');
    expect(o.connectionAlive).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(attempts).toHaveLength(3);
    const original = fakeLink();
    attempts[2]!.resolve(original);
    await flush();
    expect(original.channel.sent).toContainEqual(expect.objectContaining({ t: 'sync', match: o.seed }));
    original.channel.deliver({ t: 'pause-sync', match: o.seed, seq: 0, reason: null, point: false, serial: 0 });
    expect(o.phase).toBe('playing');
    expect(original.close).not.toHaveBeenCalled();
    svc.leave();
  });

  it('a host does not replay its seed or result to a stranger', async () => {
    const { app, svc, attempts, link } = await terminalHost();
    const o = app.session.online;
    link.drop();
    const stranger = fakeLink('sha-256 STRANGER');
    attempts[1]!.resolve(stranger);
    await flush();
    expect(stranger.close).toHaveBeenCalledTimes(1);
    expect(stranger.channel.sent).toEqual([]);
    expect(o.connectionAlive).toBe(false);
    expect(o.reconnectSince).not.toBeNull();
    svc.leave();
  });

  it('without a pinned fingerprint no reconnect is accepted (fail closed)', async () => {
    const t = setup();
    t.svc.join('ABCD');
    t.sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    const first = fakeLink(null);
    t.attempts[0]!.resolve(first);
    await flush();
    first.channel.deliver({ t: 'hello', build: 'b', rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 5, daytime: 'dusk', seasons: [],  cosmetics: { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo' as const, country: 'XX', level: null } });
    await flush();
    first.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    first.drop();
    const again = fakeLink(null);
    t.attempts[1]!.resolve(again);
    await flush();
    expect(again.close).toHaveBeenCalledTimes(1);
    expect(again.channel.sent).toEqual([]);
    expect(t.app.session.online.phase).toBe('reconnecting');
    t.svc.leave();
  });

  it('passes the page certificate to every connection of the session', async () => {
    const cert = {} as RTCCertificate;
    const attempts: Attempt[] = [];
    const app: AppState = createAppState({ createFxState, rng: seededRng(1) });
    const svc = createOnlineService({
      app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(2), openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {},
      net: {
        connectSignaling: () => fakeSignaling(), certificate: () => Promise.resolve(cert),
        connectPeer: opts => new Promise<PeerLink>((resolve, reject) => { attempts.push({ opts, resolve, reject }); }),
      },
    });
    svc.join('ABCD');
    await flush();
    expect(attempts[0]!.opts.certificate).toBe(cert);
    svc.leave();
  });
});

describe('the host\'s sky', () => {
  it('shows the host\'s daytime and seasons to the guest during the match and releases them when it ends', async () => {
    const { app, svc } = await liveGuest();
    expect(app.session.daytime).toBe('dusk');
    expect(onlineSky(app.session)).toEqual({ daytime: 'dusk', seasons: ['winter'] });
    svc.leave();
    expect(onlineSky(app.session)).toBeNull();
  });
});

describe('rematch after disconnected', () => {
  it.each(['left', 'disconnected'] as const)('preserves the %s reason and refuses a rematch after link loss', async reason => {
    const { app, svc, attempts, link } = await liveGuest();
    app.session.online.phase = 'ended';
    app.session.online.endReason = reason;
    link.drop();
    expect(app.session.online.endReason).toBe(reason);
    expect(app.session.online.connectionAlive).toBe(false);
    svc.rematch();
    await vi.advanceTimersByTimeAsync(70_000);
    expect(attempts).toHaveLength(1);
    expect(app.session.online.conn.rematch.mine).toBe(false);
    expect(app.session.online.conn.phase).not.toBe('failed');
    svc.leave();
  });
});

describe('the socket of a rejoin', () => {
  it('counts as a member only once the server seated it: after `full` it joins again', async () => {
    const { svc, attempts, sockets, link } = await liveGuest();
    sockets[0]!.end();
    link.drop();
    expect(sockets).toHaveLength(2);
    expect(attempts[1]!.opts.rejoin).toMatchObject({ reuse: false });
    attempts[1]!.reject(new ConnectError('full'));
    await vi.advanceTimersByTimeAsync(500);
    expect(attempts[2]!.opts.rejoin).toMatchObject({ reuse: false });
    expect(sockets).toHaveLength(2);
    sockets[1]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    attempts[2]!.reject(new ConnectError('timeout'));
    await vi.advanceTimersByTimeAsync(500);
    expect(attempts[3]!.opts.rejoin).toMatchObject({ reuse: true });
    svc.leave();
  });
});

describe('a stale reconnect', () => {
  it('whose retry delay outlives the session makes no further attempt and closes nothing of the next session', async () => {
    const { app, svc, attempts, sockets } = await reconnectingGuest();
    attempts[1]!.reject(new ConnectError('timeout'));
    await flush();   // in the retry delay now
    svc.leave();
    svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
    const count = attempts.length, socketCount = sockets.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(attempts).toHaveLength(count);
    expect(sockets).toHaveLength(socketCount);
    expect(sockets.at(-1)!.closeCalled).toBe(false);
    expect(app.session.online.conn.role).toBe('host');
  });
  it.each(['resolve', 'reject'] as const)('a reconnect %s after replacement cannot close the new room', async outcome => {
    const { app, svc, attempts, sockets, link } = await reconnectingGuest();
    svc.leave();
    expect(sockets[0]!.closeCalled).toBe(true);
    svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
    const next = fakeLink();
    attempts[2]!.resolve(next);
    await flush();
    const late = fakeLink();
    if (outcome === 'resolve') attempts[1]!.resolve(late);
    else attempts[1]!.reject(new ConnectError('timeout'));
    link.lateClose();
    await vi.advanceTimersByTimeAsync(2000);
    expect(late.close).toHaveBeenCalledTimes(outcome === 'resolve' ? 1 : 0);
    expect(next.close).not.toHaveBeenCalled();
    expect(sockets[1]!.closeCalled).toBe(false);
    expect(app.session.online.conn).toMatchObject({ role: 'host', phase: 'connecting', error: null });
    expect(app.session.online.connectionAlive).toBe(true);
    svc.leave();
  });

  it('a repeated close from the replaced link cannot disconnect the adopted link', async () => {
    const { app, svc, attempts, link } = await reconnectingGuest();
    const recovered = fakeLink();
    attempts[1]!.resolve(recovered);
    await flush();
    recovered.channel.deliver({ t: 'pause-sync', match: app.session.online.seed, seq: 0, reason: null, point: false, serial: 0 });
    link.lateClose();
    expect(app.session.online.phase).toBe('playing');
    expect(app.session.online.connectionAlive).toBe(true);
    expect(attempts).toHaveLength(2);
    expect(recovered.close).not.toHaveBeenCalled();
    svc.leave();
  });
});

describe('quick match', () => {
  /** A quick host whose link is up and whose handshake completed: `found`, waiting for the auto start. */
  async function foundHost(link = fakeLink()) {
    const t = setup();
    t.svc.quick();
    t.attempts[0]!.opts.quick!.onSeat('host', 'ABCD');
    t.attempts[0]!.resolve(link);
    await flush();
    const ch = link.channel as ReturnType<typeof handChannel>;
    const hello = ch.sent[0] as Extract<NetMsg, { t: 'hello' }>;
    ch.deliver({ t: 'welcome', cosmetics: hello.cosmetics });
    for (let n = 0; n < 5; n++) ch.deliver({ t: 'pong', n });
    ch.deliver({ t: 'accept' });   // the guest side wants the match
    await flush();
    return { ...t, link, ch };
  }

  it('redraws quick search every second and keeps its start through retries (#2310)', async () => {
    const { svc, app, changed, attempts } = setup();
    const since = Date.now();
    svc.quick();
    expect(app.session.online.conn.searchSince).toBe(since);
    changed.mockClear();
    await vi.advanceTimersByTimeAsync(999);
    expect(changed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(changed).toHaveBeenCalledTimes(1);
    attempts[0]!.reject(new ConnectError('timeout'));
    await flush();
    expect(app.session.online.conn.searchSince).toBe(since);
    changed.mockClear();
    await vi.advanceTimersByTimeAsync(1000);
    expect(changed).toHaveBeenCalledTimes(1);
    svc.leave(); changed.mockClear();
    await vi.advanceTimersByTimeAsync(1000);
    expect(changed).not.toHaveBeenCalled();
  });

  it('keeps refreshing while seated as the lone quick host (#2310)', async () => {
    const { svc, attempts, changed, app } = setup();
    svc.quick();
    attempts[0]!.opts.quick!.onSeat('host', 'ABCD');
    expect(app.session.online.conn.phase).toBe('waiting');
    changed.mockClear();
    await vi.advanceTimersByTimeAsync(2000);
    expect(changed).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(499);
    attempts[0]!.reject(new ConnectError('timeout')); await flush();
    changed.mockClear();
    await vi.advanceTimersByTimeAsync(501);
    expect(changed, 'a pairing retry keeps the original one-second refresh cadence').toHaveBeenCalledTimes(1);
    svc.leave();
  });

  it('sends its own build id and plays the quick rules', async () => {
    const { svc, attempts, app } = setup();
    svc.quick();
    expect(attempts[0]!.opts).toMatchObject({ role: 'quick', quick: { build: 'b', pairedTimeoutMs: 15_000 } });
    expect(app.session.online.conn).toMatchObject({ phase: 'waiting', quick: true });
    expect(app.session.online.rules).toMatchObject({ mode: 'online', turbo: false, setsMode: 1 });
  });

  it('starts the host 1500 ms after found, not before', async () => {
    const { app, ch } = await foundHost();
    expect(app.session.online.conn.phase).toBe('found');
    await vi.advanceTimersByTimeAsync(1499);
    expect(ch.sent.some(m => m.t === 'start')).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ch.sent.some(m => m.t === 'start')).toBe(true);
  });

  it('opens a new socket and tries again, without a message, when the link drops in found', async () => {
    const { app, svc, attempts, sockets, link } = await foundHost();
    link.drop();
    await flush();
    expect(sockets).toHaveLength(2);
    expect(attempts).toHaveLength(2);
    expect(sockets[0]!.closeCalled).toBe(true);
    expect(app.session.online.conn).toMatchObject({ phase: 'waiting', error: null });
    svc.leave();
  });

  it('fails after three failed pairings with the last error and exactly three sockets', async () => {
    const { app, attempts, sockets, svc } = setup();
    svc.quick();
    for (let i = 0; i < 3; i++) {
      sockets[i]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
      attempts[i]!.reject(new ConnectError('timeout'));
      await flush();
    }
    expect(sockets).toHaveLength(3);
    expect(app.session.online.conn).toMatchObject({ phase: 'failed', error: 'no-direct' });
  });

  it('says nobody is there when the socket closes while waiting', async () => {
    const { app, attempts, sockets, svc } = setup();
    svc.quick();
    attempts[0]!.reject(new ConnectError('signaling-closed'));
    await flush();
    expect(sockets).toHaveLength(1);
    expect(app.session.online.conn).toMatchObject({ phase: 'failed', error: 'nobody' });
  });

  it('shows queue-full without trying again', async () => {
    const { app, attempts, sockets, svc } = setup();
    svc.quick();
    attempts[0]!.reject(new ConnectError('queue-full'));
    await flush();
    expect(sockets).toHaveLength(1);
    expect(app.session.online.conn.error).toBe('queue-full');
  });

  it.each(['resolve', 'reject'] as const)('ignores a late peer %s after leave() and replacement', async outcome => {
    const { app, svc, attempts, sockets } = setup();
    svc.quick();
    const old = attempts[0]!;
    svc.leave();
    svc.join('EFGH');
    const next = fakeLink(), late = fakeLink();
    attempts[1]!.resolve(next);
    await flush();
    old.opts.quick!.onSeat('host', 'ABCD');
    if (outcome === 'resolve') old.resolve(late); else old.reject(new ConnectError('timeout'));
    await flush();
    expect(late.close).toHaveBeenCalledTimes(outcome === 'resolve' ? 1 : 0);
    expect(next.close).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(2);
    expect(sockets[0]!.closeCalled).toBe(true);
    expect(sockets[1]!.closeCalled).toBe(false);
    expect(app.session.online.conn).toMatchObject({ phase: 'connecting', role: 'guest', code: 'EFGH', error: null, quick: false });
    svc.leave();
  });

  it('reconnect adopts a new link and rematch reuses it until leave sends its message and closes after the grace interval', async () => {
    const { app, svc, attempts, sockets, link } = await foundHost();
    await vi.advanceTimersByTimeAsync(1500);
    expect(app.session.online.phase).toBe('playing');
    expect(link.close).not.toHaveBeenCalled();
    link.drop();
    expect(app.session.online.phase).toBe('reconnecting');
    expect(attempts[1]!.opts).toMatchObject({ role: 'host', code: 'ABCD', keepSignaling: true });
    const adopted = fakeLink();
    attempts[1]!.resolve(adopted);
    await flush();
    expect(link.close).toHaveBeenCalledOnce();   // the replaced connection does not stay open beside the new one (#2896)
    expect(adopted.close).not.toHaveBeenCalled();
    expect(app.session.online.phase).toBe('reconnecting');
    adopted.channel.deliver({ t: 'pause-sync', match: app.session.online.seed, seq: 0, reason: null, point: false, serial: 0 });
    expect(app.session.online.phase).toBe('playing');
    link.lateClose();   // the replaced link reports its end late: no news for the match on the new one
    await vi.advanceTimersByTimeAsync(1500);
    expect(attempts).toHaveLength(2);
    expect(app.session.online.phase).toBe('playing');
    expect(adopted.channel.sent).toContainEqual(expect.objectContaining({ t: 'sync', match: app.session.online.seed, next: 0, verified: -1 }));
    adopted.channel.deliver({ t: 'leave', match: app.session.online.seed }); // the match ended, the link is still open
    expect(app.session.online.phase).toBe('ended');
    const messages = adopted.channel.sent.length;
    svc.rematch();
    expect(attempts).toHaveLength(2);
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.closeCalled).toBe(false);
    expect(adopted.close).not.toHaveBeenCalled();
    const hello = adopted.channel.sent[messages] as Extract<NetMsg, { t: 'hello' }>;
    expect(hello.t).toBe('hello');
    adopted.channel.deliver({ t: 'welcome', cosmetics: hello.cosmetics });
    for (let n = 0; n < 5; n++) adopted.channel.deliver({ t: 'pong', n });
    await flush();
    expect(app.session.online.phase).toBe('playing');
    const seed = app.session.online.seed;   // leave resets every per-match field (#2109)
    svc.leave();
    expect(adopted.channel.sent.at(-1)).toEqual({ t: 'leave', match: seed });
    expect(sockets[0]!.closeCalled).toBe(true);
    expect(adopted.close).not.toHaveBeenCalled();
    // A new attempt must not become the target of the detached link's delayed close.
    svc.join('EFGH');
    const next = fakeLink();
    attempts[2]!.resolve(next);
    await vi.advanceTimersByTimeAsync(299);
    expect(adopted.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(adopted.close).toHaveBeenCalledTimes(1);
    expect(next.close).not.toHaveBeenCalled();
    expect(sockets[1]!.closeCalled).toBe(false);
    expect(app.session.online.conn).toMatchObject({ phase: 'connecting', error: null, code: 'EFGH' });
    svc.leave();
  });

  it('a late pair-type result from a replaced handshake cannot update the next attempt', async () => {
    const old = fakeLink();
    let finishPair!: (type: 'host') => void;
    old.pairType = () => new Promise(resolve => { finishPair = resolve; });
    const { app, svc, sockets } = await foundHost(old);
    svc.join('EFGH');
    finishPair('host');
    await flush();
    expect(old.close).toHaveBeenCalledTimes(1);
    expect(sockets[1]!.closeCalled).toBe(false);
    expect(app.session.online.conn).toMatchObject({ phase: 'connecting', code: 'EFGH', pairType: null, error: null });
    svc.leave();
  });

  it('counts a silent host stranger (link open, no welcome) as a failed pairing after 15 s, three times, then no-direct', async () => {
    const { app, attempts, sockets, svc } = setup();
    svc.quick();
    for (let i = 0; i < 3; i++) {
      attempts[i]!.opts.quick!.onSeat('host', 'ABCD');
      attempts[i]!.resolve(fakeLink());
      await vi.advanceTimersByTimeAsync(14_999);
      expect(app.session.online.conn.phase).not.toBe('failed');
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(sockets).toHaveLength(3);
    expect(app.session.online.conn).toMatchObject({ phase: 'failed', error: 'no-direct' });
  });

  it('does the same for a silent guest stranger (link open, no hello)', async () => {
    const { app, attempts, sockets, svc } = setup();
    svc.quick();
    attempts[0]!.opts.quick!.onSeat('guest', 'ABCD');
    attempts[0]!.resolve(fakeLink());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(sockets).toHaveLength(2);
    expect(app.session.online.conn).toMatchObject({ phase: 'waiting', error: null });
  });

  it('cancels the watchdog once the match starts and on leave()', async () => {
    const { app, svc, ch } = await foundHost();
    await vi.advanceTimersByTimeAsync(1500);
    expect(ch.sent.some(m => m.t === 'start')).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(app.session.online.conn.phase).toBe('found');
    expect(app.session.online.conn.error).toBeNull();
    svc.leave();
  });
});

describe('exportLog (AC-6)', () => {
  const hs = { rules: { mode: 'online' as const, turbo: true, setsMode: 3 as const, custom: { ...CUSTOM_DEFAULT } }, seed: 4242, daytime: 'noon' as const, seasons: [] as [], delay: 3, maxPredictionTicks: 8, cosmetics: [{ ball: 'ball:earth', name: 'A', color: 'Orange', skin: { id: 'bumps', parts: [] }, country: 'DE', level: null }, { ball: 'ball:swirl', name: 'B', color: 'Blau', skin: { id: 'bumps', parts: [] }, country: 'FR', level: null }] as [Cosmetics, Cosmetics] };
  it('hands one parsable JSON file named after the seed and the side to download', () => {
    const files: Array<[string, string]> = [];
    const { app, svc } = setup((name, text) => { files.push([name, text]); });
    svc.exportLog();
    expect(files).toEqual([]);   // no match: nothing to save
    onlineMatch(app).start({ result: hs, side: 1, channel: handChannel(), build: 'b' });
    svc.exportLog();
    expect(files).toEqual([]);   // still running
    app.session.online.phase = 'ended'; app.session.online.endReason = 'left';
    svc.exportLog();
    expect(files).toHaveLength(1);
    expect(files[0]![0]).toBe('wobble-beach-log-4242-guest.json');
    expect(JSON.parse(files[0]![1])).toEqual(JSON.parse(JSON.stringify(onlineMatchLog(app))));
    app.session.online.side = 0;
    svc.exportLog();
    expect(files[1]![0]).toBe('wobble-beach-log-4242-host.json');
  });
});

describe('quick match in the background (issue 205)', () => {
  const conn = (app: AppState) => app.session.online.conn;
  /** setup() with a counting `startBot` and `notify`. */
  function bgSetup() {
    const attempts: Attempt[] = [];
    const sockets: FakeSignaling[] = [];
    const app: AppState = createAppState({ createFxState, rng: seededRng(1) });
    const calls = { bot: 0, notes: [] as string[] };
    const svc: OnlineService = createOnlineService({
      app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(2), openMatch() {}, changed() {}, download() {},
      startBot: () => { calls.bot++; app.session.mode = 'bot'; }, notify: text => { calls.notes.push(text); },
      net: {
        connectSignaling: () => { const s = fakeSignaling(); sockets.push(s); return s; },
        connectPeer: opts => new Promise<PeerLink>((resolve, reject) => { attempts.push({ opts, resolve, reject }); }),
      },
    });
    return { app, svc, attempts, sockets, calls };
  }
  /** A bot match is running while a quick host's link comes up and its handshake completes: `found`. */
  async function backgroundFound(t = bgSetup(), index = 0) {
    t.svc.playBotWhileWaiting();
    t.attempts[index]!.opts.quick!.onSeat('host', 'ABCD');
    const link = fakeLink();
    t.attempts[index]!.resolve(link);
    await flush();
    const ch = link.channel as ReturnType<typeof handChannel>;
    const hello = ch.sent[0] as Extract<NetMsg, { t: 'hello' }>;
    ch.deliver({ t: 'welcome', cosmetics: hello.cosmetics });
    for (let n = 0; n < 5; n++) ch.deliver({ t: 'pong', n });
    await flush();
    return { ...t, link, ch };
  }

  it('offers the alternatives at 20 000 ms after the first click, also across a failed try (AC-1)', async () => {
    const { app, svc, attempts, sockets } = bgSetup();
    svc.quick();
    await vi.advanceTimersByTimeAsync(10_000);
    attempts[0]!.opts.quick!.onSeat('guest', 'ABCD');
    const link = fakeLink();
    attempts[0]!.resolve(link);
    await flush();
    link.channel.deliver({ t: 'reject', reason: 'version' });
    await flush();
    expect(sockets).toHaveLength(2);
    expect(sockets[0]!.closeCalled).toBe(true);
    expect(link.close).toHaveBeenCalledTimes(1);
    for (const off of link.subscriptions) expect(off).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(conn(app).alternatives).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(conn(app).alternatives).toBe(true);
    svc.leave();
    expect(conn(app).alternatives).toBe(false);
  });

  it('plays a bot match while exactly one socket stays open (AC-2)', () => {
    const { app, svc, sockets, attempts, calls } = bgSetup();
    svc.quick();
    svc.playBotWhileWaiting();
    expect(calls.bot).toBe(1);
    expect(conn(app)).toMatchObject({ phase: 'waiting', background: true });
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.closeCalled).toBe(false);
    expect(attempts).toHaveLength(1);
  });

  it('does nothing while connecting or without a search (AC-2)', () => {
    const { app, svc, attempts, calls } = bgSetup();
    svc.playBotWhileWaiting();
    expect(calls.bot).toBe(0);
    svc.quick();
    attempts[0]!.opts.quick!.onSeat('guest', 'ABCD');
    expect(conn(app).phase).toBe('connecting');
    svc.playBotWhileWaiting();
    expect(calls.bot).toBe(0);
    expect(conn(app).background).toBe(false);
  });

  it('shows a match found in the background without a start and counts 15 s; start() inside the window plays online (AC-3)', async () => {
    const t = bgSetup();
    t.svc.quick();
    const { app, svc, ch } = await backgroundFound(t);
    expect(conn(app)).toMatchObject({ phase: 'found', acceptLeft: 15 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(conn(app).acceptLeft).toBe(10);
    expect(ch.sent.some(m => m.t === 'start')).toBe(false);
    svc.start();   // our yes; the other side's player has not answered yet
    expect(ch.sent.some(m => m.t === 'start')).toBe(false);
    expect(app.session.mode).toBe('bot');
    ch.deliver({ t: 'accept' });
    expect(ch.sent.some(m => m.t === 'start')).toBe(true);
    expect(app.session.mode).toBe('online');
    expect(app.session.online.prevMode).toBe('bot');
    expect(conn(app)).toMatchObject({ background: false, acceptLeft: null });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(app.session.mode).toBe('online');
  });

  it('queues again after 15 s without an answer and leaves the bot match alone (AC-4)', async () => {
    const t = bgSetup();
    t.svc.quick();
    const { app, sockets, attempts } = await backgroundFound(t);
    const phaseBefore = app.session.match.phase;
    await vi.advanceTimersByTimeAsync(14_999);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets[0]!.closeCalled).toBe(true);
    expect(sockets).toHaveLength(2);
    expect(attempts[1]!.opts).toMatchObject({ role: 'quick' });
    expect(conn(app)).toMatchObject({ phase: 'waiting', background: true, acceptLeft: null });
    expect([app.session.mode, app.session.match.phase]).toEqual(['bot', phaseBefore]);
  });

  it('ends the search with one notice after the third unanswered match (AC-4)', async () => {
    const t = bgSetup();
    t.svc.quick();
    t.svc.playBotWhileWaiting();
    const match = t.app.session.match, phase = match.phase;
    for (let i = 0; i < 3; i++) {
      t.attempts[i]!.opts.quick!.onSeat('host', 'ABCD');
      const link = fakeLink();
      t.attempts[i]!.resolve(link);
      await flush();
      const ch = link.channel as ReturnType<typeof handChannel>;
      ch.deliver({ t: 'welcome', cosmetics: (ch.sent[0] as Extract<NetMsg, { t: 'hello' }>).cosmetics });
      for (let n = 0; n < 5; n++) ch.deliver({ t: 'pong', n });
      await vi.advanceTimersByTimeAsync(15_000);
      expect(t.sockets[i]!.closeCalled).toBe(true);
      expect(link.close).toHaveBeenCalledTimes(1);
      // The host's handshake listener is removed; the accept listener lives with the closed link.
      expect(link.subscriptions[1]).toHaveBeenCalledTimes(1);
    }
    expect(t.sockets).toHaveLength(3);
    expect(conn(t.app)).toMatchObject({ phase: 'idle', error: null, background: false });
    expect(t.calls.notes).toHaveLength(1);
    expect(t.app.session.mode).toBe('bot');
    expect(t.app.session.match).toBe(match);
    expect(match.phase).toBe(phase);
  });

  it('tells nobody-is-there with a notice, not an error screen (AC-5)', async () => {
    const { app, svc, attempts, calls } = bgSetup();
    svc.quick();
    svc.playBotWhileWaiting();
    attempts[0]!.reject(new ConnectError('signaling-closed'));
    await flush();
    expect(calls.notes).toEqual(['Gerade ist niemand da']);
    expect(conn(app)).toMatchObject({ phase: 'idle', error: null });
    expect(app.session.mode).toBe('bot');
  });

  it('starts the match by itself when a friend arrives over the link while waiting in the foreground (AC-5)', async () => {
    const t = bgSetup();
    t.svc.quick();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(conn(t.app).alternatives).toBe(true);
    t.attempts[0]!.opts.quick!.onSeat('host', 'ABCD');
    const link = fakeLink();
    t.attempts[0]!.resolve(link);
    await flush();
    const ch = link.channel as ReturnType<typeof handChannel>;
    ch.deliver({ t: 'welcome', cosmetics: (ch.sent[0] as Extract<NetMsg, { t: 'hello' }>).cosmetics });
    for (let n = 0; n < 5; n++) ch.deliver({ t: 'pong', n });
    ch.deliver({ t: 'accept' });
    await flush();
    expect(conn(t.app).phase).toBe('found');
    await vi.advanceTimersByTimeAsync(1500);
    expect(ch.sent.some(m => m.t === 'start')).toBe(true);
    expect(t.app.session.mode).toBe('online');
  });

  it('cancels with leave() and forgets the background search', async () => {
    const t = bgSetup();
    t.svc.quick();
    const { app, svc } = await backgroundFound(t);
    svc.leave();
    expect(conn(app)).toMatchObject({ phase: 'idle', background: false, acceptLeft: null, quick: false });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.sockets).toHaveLength(1);
  });
});

describe('two quick-match peers, both must say yes (issue 205 bounce)', () => {
  /** Two real services over one fake link with 200-300 ms per hop (the handshake takes seconds); `host` waits, `guest` joins its room. */
  async function pair(bg: { host?: boolean; guest?: boolean; guestRetry?: boolean; logoBall?: boolean } = {}) {
    const link = fakeChannelLink({ seed: 7, minLatency: 2, maxLatency: 3, jitter: 0 });
    const make = (seed: number) => {
      const attempts: Attempt[] = [];
      const app: AppState = createAppState({ createFxState, rng: seededRng(seed) });
      const rematches = { n: 0 };
      const svc: OnlineService = createOnlineService({
        app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(seed + 1), openMatch() {}, changed() {},
        download() {}, startBot: () => { app.session.mode = 'bot'; }, notify() {}, rematchStarted: () => { rematches.n++; },
        net: {
          connectSignaling: () => fakeSignaling(),
          connectPeer: opts => new Promise<PeerLink>((resolve, reject) => { attempts.push({ opts, resolve, reject }); }),
        },
      });
      return { app, svc, attempts, rematches, c: app.session.online.conn };
    };
    const host = make(1), guest = make(11);
    if (bg.logoBall) {
      for (const [peer, ball] of [[host, 'ball:earth'], [guest, 'ball:swirl']] as const) peer.app.session.profile = { id: ball, name: ball, ball, ballEquipmentVersion: 2, color: 'Orange', country: 'DE', device: 'auto', skin: { id: 'naked', parts: [] }, inventory: ['ball:logo', ball] };
    }
    const peerLink = (end: 0 | 1): PeerLink => ({ channel: link.ends[end], close() {}, onClose: () => () => {}, pairType: () => Promise.resolve('host'), onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: `sha-256 END${end}` });
    /** Time passes in 100 ms steps; the link delivers once per step. */
    const run = async (ms: number) => { for (let t = 0; t < ms; t += 100) { await vi.advanceTimersByTimeAsync(100); link.advance(); } };
    host.svc.quick(); guest.svc.quick();
    if (bg.host) host.svc.playBotWhileWaiting();
    if (bg.guest) guest.svc.playBotWhileWaiting();
    // A failed first try: the background search is seated as guest only on its retry.
    const gi = bg.guestRetry ? 1 : 0;
    if (bg.guestRetry) { guest.attempts[0]!.reject(new ConnectError('timeout')); await flush(); }
    host.attempts[0]!.opts.quick!.onSeat('host', 'ABCD');
    guest.attempts[gi]!.opts.quick!.onSeat('guest', 'ABCD');
    host.attempts[0]!.resolve(peerLink(0));
    guest.attempts[gi]!.resolve(peerLink(1));
    return { host, guest, run };
  }

  // #2412: giving up keeps the link; the other side hears `giveUp` (not `leave`), both end, and each side can ask for the rematch.
  it('a give-up ends both sides on a link that stays open, and the rematch starts when both ask', async () => {
    const { host, guest, run } = await pair();
    await run(6_000);
    host.svc.start(); await run(1_000);
    for (const peer of [host, guest]) { expect(peer.app.session.online.phase).toBe('playing'); peer.app.session.match.score = [2, 1]; }
    guest.svc.giveUp(); await run(1_000);
    expect(guest.app.session.online).toMatchObject({ phase: 'ended', endReason: 'gaveUp', connectionAlive: true, departureEnd: { winner: 0 } });
    expect(host.app.session.online).toMatchObject({ phase: 'ended', endReason: 'peerGaveUp', connectionAlive: true, departureEnd: { winner: 0 } });
    await run(1_000);   // far past the leave grace: nothing closed the link
    for (const peer of [host, guest]) expect(peer.app.session.online.connectionAlive).toBe(true);
    host.svc.giveUp();   // a second give-up after the end changes nothing
    expect(host.app.session.online.endReason).toBe('peerGaveUp');
    guest.svc.rematch(); await run(500);
    expect(guest.app.session.online.conn.rematch.mine).toBe(true);
    host.svc.rematch(); await run(6_000);
    expect([host.rematches.n, guest.rematches.n]).toEqual([1, 1]);
    for (const peer of [host, guest]) expect(peer.app.session.online.phase).toBe('playing');
  });

  it('273 distinct owned balls reach both sessions on initial match and rematch', async () => {
    const { host, guest, run } = await pair({ logoBall: true });
    await run(6_000);
    expect([host.c.phase, guest.c.phase]).toEqual(['found', 'found']);
    host.svc.start(); await run(1_000);
    for (const peer of [host, guest]) {
      expect(peer.app.session.online.phase).toBe('playing');
      expect(peer.app.session.online.cosmetics.map(c => c.ball)).toEqual(['ball:earth', 'ball:swirl']);
      expect(peer.app.session.ballBySide).toEqual(['ball:earth', 'ball:swirl']);
      // Terminal-game fixture: release the game reader before the service re-handshakes.
      peer.app.session.online.runner!.dispose();
      peer.app.session.online.phase = 'ended'; peer.app.session.online.endReason = 'over';
    }
    expect([host.rematches.n, guest.rematches.n]).toEqual([0, 0]);   // the first match is no rematch (#940)
    host.svc.rematch(); guest.svc.rematch(); await run(6_000);
    expect([host.rematches.n, guest.rematches.n]).toEqual([1, 1]);
    for (const peer of [host, guest]) {
      expect(peer.app.session.online.phase).toBe('playing');
      expect(peer.app.session.online.cosmetics.map(c => c.ball)).toEqual(['ball:earth', 'ball:swirl']);
      expect(peer.app.session.ballBySide).toEqual(['ball:earth', 'ball:swirl']);
      peer.svc.leave();
    }
    expect(guest.app.session.profile?.ball).toBe('ball:swirl');
  });

  it('a background guest keeps its bot match until its own SPIELEN, then both start together', async () => {
    const { host, guest, run } = await pair({ guest: true });
    await run(6_000);
    expect([host.c.phase, guest.c.phase]).toEqual(['found', 'found']);
    expect(guest.c.acceptLeft).not.toBeNull();
    expect(host.app.session.mode).not.toBe('online');
    expect(guest.app.session.mode).toBe('bot');
    await run(5_000);
    expect(host.app.session.mode).not.toBe('online');
    guest.svc.start();
    await run(1_000);
    expect([host.app.session.mode, guest.app.session.mode]).toEqual(['online', 'online']);
    expect(guest.app.session.online.prevMode).toBe('bot');
  });

  it('a background guest without an answer keeps the bot match and searches again', async () => {
    const { host, guest, run } = await pair({ guest: true });
    await run(25_000);
    expect(guest.app.session.mode).toBe('bot');
    expect(host.app.session.mode).not.toBe('online');
    expect(guest.attempts).toHaveLength(2);
    expect(guest.c.background).toBe(true);
  });

  it('a foreground guest still waits when the background host says yes near the end of its window', async () => {
    const { host, guest, run } = await pair({ host: true });
    await run(2_000);
    for (let i = 0; i < 100 && host.c.phase !== 'found'; i++) await run(100);
    expect(host.c.phase).toBe('found');
    await run(host.c.acceptLeft! * 1000 - 1_500);   // almost the whole advertised window
    expect(host.c.acceptLeft).toBeLessThanOrEqual(2);
    expect(guest.c.phase).toBe('found');
    host.svc.start();
    await run(1_000);
    expect([host.app.session.mode, guest.app.session.mode]).toEqual(['online', 'online']);
  });

  it('a background retry seated as guest keeps the bot match without a yes, and both start together after it', async () => {
    const { host, guest, run } = await pair({ guest: true, guestRetry: true });
    await run(12_000);
    expect([host.c.phase, guest.c.phase]).toEqual(['found', 'found']);
    expect(guest.c.acceptLeft).not.toBeNull();
    expect([host.app.session.mode === 'online', guest.app.session.mode]).toEqual([false, 'bot']);
    guest.svc.start();
    await run(1_000);
    expect([host.app.session.mode, guest.app.session.mode]).toEqual(['online', 'online']);
    expect(guest.app.session.online.prevMode).toBe('bot');
  });
});

describe('a premature start (issue 205 bounce 2)', () => {
  it('from the host before the background guest said yes leaves the bot match alone and queues again', async () => {
    const t = setup();
    t.svc.quick();
    t.svc.playBotWhileWaiting();
    t.app.session.mode = 'bot';
    t.attempts[0]!.opts.quick!.onSeat('guest', 'ABCD');
    const link = fakeLink();
    t.attempts[0]!.resolve(link);
    await flush();
    const ch = link.channel as ReturnType<typeof handChannel>;
    ch.deliver({ t: 'hello', build: 'b', rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 5, daytime: 'noon', seasons: [],  cosmetics: { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo' as const, country: 'XX', level: null } });
    await flush();
    ch.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(t.app.session.mode).toBe('bot');
    expect(ch.sent.some(m => m.t === 'accept')).toBe(false);
    expect(t.attempts).toHaveLength(2);
    expect(t.app.session.online.conn).toMatchObject({ phase: 'waiting', background: true });
  });
});

it('260 routes the real transport through an injected ordered stall before the handshake', async () => {
  const timers: ReturnType<typeof setTimeout>[] = [];
  const t = setup(undefined, channel => ({
    channel: { onMessage: channel.onMessage, send: msg => { timers.push(setTimeout(() => channel.send(msg), 100)); } },
    reset() { for (const timer of timers.splice(0)) clearTimeout(timer); },
    dispose() { for (const timer of timers.splice(0)) clearTimeout(timer); },
  }));
  t.svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
  const link = fakeLink(); t.attempts[0]!.resolve(link); await flush();
  expect(link.channel.sent, 'profiled reliable channel must preserve order across retransmission delay').toEqual([]);
  await vi.advanceTimersByTimeAsync(100);
  expect(link.channel.sent[0]?.t).toBe('hello');
  t.svc.leave();
  expect(vi.getTimerCount()).toBe(0);
});

describe('invite achievement wiring', () => {
  const RULES = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } };
  const COS = { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] as string[] }, ball: 'ball:logo' as const, country: 'XX', level: null as number | null };
  function withInvite() {
    const recorded: string[] = [];
    const attempts: Attempt[] = [];
    const sockets: FakeSignaling[] = [];
    const app: AppState = createAppState({ createFxState, rng: seededRng(1) });
    const svc = createOnlineService({
      app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(2), openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {},
      invite: { token: () => 'tok', guestId: () => 'me', record: h => recorded.push(h) },
      net: {
        connectSignaling: () => { const s = fakeSignaling(); sockets.push(s); return s; },
        connectPeer: opts => new Promise<PeerLink>((resolve, reject) => { attempts.push({ opts, resolve, reject }); }),
      },
    });
    return { svc, attempts, sockets, recorded };
  }
  async function guestJoins(viaLink: boolean) {
    const t = withInvite();
    t.svc.join('ABCD', viaLink);
    t.sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    const link = fakeLink();
    t.attempts[0]!.resolve(link);
    await flush();
    link.channel.deliver({ t: 'hello', build: 'b', rules: RULES, seed: 5, daytime: 'noon', seasons: [],  cosmetics: COS, invite: 'hostTok' });
    await flush();
    return link.channel.sent.find(m => m.t === 'welcome');
  }
  it('a guest that joined by the room link answers hello with a hash, not its profile id', async () => {
    const welcome = await guestJoins(true);
    expect(welcome).toMatchObject({ t: 'welcome', linkJoin: { id: expect.any(String) } });
    expect(JSON.stringify(welcome)).not.toContain('"me"');
  });
  it('a guest that typed the code sends no link join', async () => {
    const welcome = await guestJoins(false);
    expect(welcome).toBeDefined();
    expect(welcome).not.toHaveProperty('linkJoin');
  });
  it('the host records a link-joined guest only once the handshake completed', async () => {
    const t = withInvite();
    t.svc.host(RULES);
    t.attempts[0]!.opts.onRoom!('ABCD');
    t.sockets[0]!.emit({ t: 'room', code: 'ABCD' });
    const link = fakeLink();
    t.attempts[0]!.resolve(link);
    await flush();
    expect(link.channel.sent.find(m => m.t === 'hello')).toMatchObject({ invite: 'tok' });
    link.channel.deliver({ t: 'welcome', cosmetics: COS, linkJoin: { id: 'abc' } });
    await flush();
    expect(t.recorded).toEqual([]);
    for (let n = 0; n < 5; n++) { link.channel.deliver({ t: 'pong', n }); await flush(); }
    expect(t.recorded).toEqual(['abc']);
  });
});


it('keeps unpublished catalogue languages out of signaling metadata', async () => {
  await loadLang('es');
  setLang('es');
  const t = setup();
  try {
    t.svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
    await flush();
    expect(t.attempts[0].opts.card?.lang).toBe('en');
  } finally { t.svc.leave(); setLang('de'); }
});

describe('failureOf: an unreachable signalling server (#1426 T3)', () => {
  it('maps a closed signalling server to unreachable, not to no-direct', () => {
    expect(failureOf(new ConnectError('signaling-closed'))).toBe('unreachable');
  });
  it('a join the signalling server closed shows unreachable and marks the server unreachable; Retry runs the join again and clears the flag', async () => {
    const { app, svc, attempts } = setup();
    svc.join('ABCD');
    attempts[0]!.reject(new ConnectError('signaling-closed'));
    await flush();
    expect(app.session.online.conn).toMatchObject({ phase: 'failed', error: 'unreachable' });
    expect(onlineMatch(app).view().reach).toBe('unreachable');
    svc.retry();
    expect(attempts).toHaveLength(2);
    expect(app.session.online.conn).toMatchObject({ error: null, code: 'ABCD' });
    expect(onlineMatch(app).view().reach).toBe('ok');
  });
  it('a connect timeout leaves the server reachable', async () => {
    const { app, svc, attempts } = setup();
    svc.host({ mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 });
    attempts[0]!.reject(new ConnectError('timeout'));
    await flush();
    expect(onlineMatch(app).view().reach).toBe('ok');
  });
  it('a quick search whose socket opened and then closed with nobody keeps the server reachable', async () => {
    const { app, svc, attempts } = setup();
    svc.quick();
    attempts[0]!.reject(new ConnectError('signaling-closed'));
    await flush();
    expect(app.session.online.conn).toMatchObject({ phase: 'failed', error: 'nobody' });
    expect(onlineMatch(app).view().reach).toBe('ok');
  });
  it('a quick search whose socket never opened marks the server unreachable, not nobody, and tries no second socket', async () => {
    const { app, svc, attempts, sockets, signal } = setup();
    signal.opens = false;
    svc.quick();
    attempts[0]!.reject(new ConnectError('signaling-closed'));
    await flush();
    expect(app.session.online.conn).toMatchObject({ phase: 'failed', error: 'unreachable' });
    expect(onlineMatch(app).view().reach).toBe('unreachable');
    expect(sockets).toHaveLength(1);
    expect(attempts).toHaveLength(1);
  });
  it('a quick search whose socket opened late, then closed with nobody, is still nobody', async () => {
    const { app, svc, attempts, sockets, signal } = setup();
    signal.opens = false;
    svc.quick();
    sockets[0]!.open();
    attempts[0]!.reject(new ConnectError('signaling-closed'));
    await flush();
    expect(app.session.online.conn).toMatchObject({ phase: 'failed', error: 'nobody' });
    expect(onlineMatch(app).view().reach).toBe('ok');
  });
});

describe('online service: the match code comes before the transport (#2088)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const hello = { t: 'hello', build: 'b', rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 5, daytime: 'dusk', seasons: ['winter'], cosmetics: { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo' as const, country: 'XX', level: null } } as const;

  it('a slow load holds the transport back; once the code is in, the guest meets the host and starts', async () => {
    let arrive!: () => void;
    const t = setup(undefined, undefined, undefined, () => new Promise<void>(resolve => { arrive = resolve; }));
    t.svc.join('ABCD');
    await flush();
    expect(t.attempts).toHaveLength(0);   // no peer meets this side while its match code is on the way
    expect(t.app.session.online.conn.phase).toBe('connecting');   // the search spinner shows meanwhile
    arrive(); await flush();
    expect(t.attempts).toHaveLength(1);
    t.sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    const link = fakeLink();
    t.attempts[0]!.resolve(link); await flush();
    link.channel.deliver(hello as never); await flush();
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 }); await flush();
    expect(t.app.session.online.phase).toBe('playing');
  });
  it('an attempt left while its code loads does not proceed: no transport opens for it (#2203)', async () => {
    let arrive!: () => void;
    const t = setup(undefined, undefined, undefined, () => new Promise<void>(resolve => { arrive = resolve; }));
    t.svc.join('ABCD');
    await flush();
    t.svc.leave();
    arrive(); await flush();
    expect(t.attempts).toHaveLength(0);
    expect(t.app.session.online.conn.phase).toBe('idle');
  });
  it('a failed load ends the attempt through the connect failure, before any transport opens', async () => {
    const t = setup(undefined, undefined, undefined, () => Promise.reject(new TypeError('Importing a module script failed.')));
    t.svc.quick();
    await flush();
    expect(t.attempts).toHaveLength(0);
    expect(t.sockets).toHaveLength(0);
    expect(t.app.session.online.conn.phase).toBe('failed');
    expect(t.app.session.online.phase).toBe('idle');
  });
});


describe('bot after failed connection (#2311)', () => {
  it.each(['no-direct', 'nobody'] as const)('plays a bot after %s while preserving the failure card for a cancelled local start', error => {
    const { svc, app, startBot } = setup();
    onlineMatch(app).conn.apply({ type: 'failed', error });
    svc.playBotWhileWaiting();
    expect(startBot).toHaveBeenCalledTimes(1);
    expect(app.session.online.conn).toMatchObject({ phase: 'failed', error, background: false });
  });
});

/** A timer port the test drives by hand: nothing it holds fires until `advance`, and moving the global clock never fires it. */
function manualTimers() {
  let now = 0, nextId = 1;
  const due = new Map<number, { at: number; fn: () => void }>();
  const advance = (ms: number): void => {
    const end = now + ms;
    for (;;) {
      const next = [...due.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      due.delete(next[0]); now = next[1].at; next[1].fn();
    }
    now = end;
  };
  const port: SeatTimers = { set(fn, ms) { const id = nextId++; due.set(id, { at: now + ms, fn }); return id; }, clear(h) { due.delete(h as number); } };
  return { port, advance };
}

describe('the injected timer port (#2200)', () => {
  const withPort = (extra: Partial<OnlineDeps> = {}) => {
    const timers = manualTimers();
    return { ...setup(undefined, undefined, undefined, undefined, { timers: timers.port, ...extra }), timers };
  };

  it('runs the search ticker: one redraw per second of port time', async () => {
    const t = withPort();
    t.svc.quick();
    await flush();
    t.changed.mockClear();
    t.timers.advance(1000);
    expect(t.changed).toHaveBeenCalledTimes(1);
    t.timers.advance(2000);
    expect(t.changed).toHaveBeenCalledTimes(3);
    t.svc.leave(); t.changed.mockClear();
    t.timers.advance(3000);
    expect(t.changed, 'leave stops the ticker').not.toHaveBeenCalled();
  });

  it('runs the quick host start after found', async () => {
    const t = withPort();
    t.svc.quick();
    t.attempts[0]!.opts.quick!.onSeat('host', 'ABCD');
    const link = fakeLink();
    t.attempts[0]!.resolve(link);
    await flush();
    const ch = link.channel;
    const hello = ch.sent[0] as Extract<NetMsg, { t: 'hello' }>;
    ch.deliver({ t: 'welcome', cosmetics: hello.cosmetics });
    for (let n = 0; n < 5; n++) ch.deliver({ t: 'pong', n });
    ch.deliver({ t: 'accept' });
    await flush();
    expect(t.app.session.online.conn.phase).toBe('found');
    t.timers.advance(QUICK_START_MS - 1);
    expect(ch.sent.some(m => m.t === 'start')).toBe(false);
    t.timers.advance(1);
    expect(ch.sent.some(m => m.t === 'start')).toBe(true);
  });

  it('bounds the ranked pass by the ticket deadline', async () => {
    const tickets = { usable: () => true, rankedPass: () => new Promise(() => {}) } as unknown as TicketClient;
    const t = withPort({ tickets });
    t.svc.ranked();
    await flush();
    t.timers.advance(TICKET_DEADLINE_MS - 1);
    await flush();
    expect(t.app.session.online.conn.phase).not.toBe('failed');
    t.timers.advance(1);
    await flush();
    expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'ranked' });
  });

  it('closes a left live link after the leave grace', async () => {
    const t = withPort();
    t.svc.join('ABCD');
    t.sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    const link = fakeLink();
    t.attempts[0]!.resolve(link);
    await flush();
    link.channel.deliver({ t: 'hello', build: 'b', rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 5, daytime: 'dusk', seasons: [], cosmetics: { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null } });
    await flush();
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(t.app.session.online.phase).toBe('playing');
    t.svc.leave();
    await flush();
    t.timers.advance(299);
    expect(link.close).not.toHaveBeenCalled();
    t.timers.advance(1);
    expect(link.close).toHaveBeenCalledTimes(1);
  });
});

describe('accepted friend challenge', () => {
  it.each(['host', 'guest'] as const)('T3 marks a reserved %s private, then clears the flag for an ordinary room', role => {
    const t = setup();
    t.svc.challenge({ role, code: 'ABCD', seat: 'private-seat' });
    expect(t.app.session.online.conn).toMatchObject({ privateRoom: true });
    t.svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
    expect(t.app.session.online.conn).toMatchObject({ privateRoom: false });
  });

  it('keeps accepted custom rules through async loading, ticket issue/join and both match starts', async () => {
    const rules: RuleInputs = { mode: 'bot', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: true, points: 10, gravity: 0.7 } };
    const expected = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: true, points: 10, gravity: 0.7 } };
    const ticket = { id: 'challenge-ticket', side: 0, mode: 'online', seed: 777, rules: { ...expected, level: 1 }, initialFrame: 0, version: 'v', expiresAt: 60_000,
      declared: { loadout: { skin: 'plain', parts: [], color: 'Blau', ball: 'standard' }, questPeriod: { daily: '2026-11-21', weekly: '2026-11-16' } } };
    const hostApi = memoryAccount(() => replyOf(201, ticket));
    const guestApi = memoryAccount(() => replyOf(200, { ...ticket, side: 1 }));
    let release!: () => void;
    const loaded = new Promise<void>(resolve => { release = resolve; });
    const host = setup(() => {}, undefined, undefined, () => loaded, { tickets: createTicketClient({ api: hostApi.api }) });
    const guest = setup(() => {}, undefined, undefined, () => loaded, { tickets: createTicketClient({ api: guestApi.api }) });
    host.svc.challenge({ role: 'host', code: 'ABCD', seat: 'private-host-seat', rules });
    guest.svc.challenge({ role: 'guest', code: 'ABCD', seat: 'private-guest-seat', rules });
    rules.turbo = false; rules.setsMode = 1; rules.custom.points = 25; rules.custom.gravity = 1;
    expect(host.app.session.online.rules).toEqual(expected);
    expect(guest.app.session.online.rules).toEqual(expected);
    expect(host.attempts).toEqual([]);
    release(); await flush();
    const wire = fakeChannelLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0 });
    for (const [peer, end] of [[host, 0], [guest, 1]] as const) peer.attempts[0]!.resolve({
      channel: wire.ends[end], close() {}, onClose: () => () => {}, pairType: () => Promise.resolve('host'), onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: `sha-256 END${end}`,
    });
    for (let n = 0; n < 30; n++) { await vi.advanceTimersByTimeAsync(100); wire.advance(); }
    expect(hostApi.requests).toHaveLength(1);
    expect(hostApi.requests[0]).toMatchObject({ method: 'POST', path: '/account/matches/tickets', body: { mode: 'online', rules: expected } });
    expect(guestApi.requests).toHaveLength(1);
    expect(guestApi.requests[0]).toMatchObject({ method: 'POST', path: '/account/matches/tickets/challenge-ticket/join' });
    for (const peer of [host, guest]) {
      expect(peer.app.session.online.phase).toBe('playing');
      expect(peer.app.session.online.rules).toEqual(expected);
      expect(peer.app.session.online.seed).toBe(777);
      expect(peer.app.session.online.conn.policy).toMatchObject({ rated: false, ticket: 'issued' });
    }
  });

  it.each(['turbo', 'setsMode', 'gravity'] as const)('rejects a host changing accepted custom challenge %s', async field => {
    const t = setup();
    const rules: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: true, points: 10, gravity: 0.7 } };
    t.svc.challenge({ role: 'guest', code: 'ABCD', seat: 'private-guest-seat', rules });
    const malicious: RuleInputs = { ...rules, custom: { ...rules.custom } };
    if (field === 'turbo') { malicious.turbo = false; rules.turbo = false; }
    else if (field === 'setsMode') { malicious.setsMode = 5; rules.setsMode = 5; }
    else { malicious.custom.gravity = 1.4; rules.custom.gravity = 1.4; }
    const link = fakeLink(); t.attempts[0]!.resolve(link); await flush();
    link.channel.deliver({ t: 'hello', build: 'b', rules: malicious, seed: 5, daytime: 'dusk', seasons: [], cosmetics: { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null } });
    await flush();
    expect(link.channel.sent).toContainEqual({ t: 'reject', reason: 'invalid' });
    expect(link.channel.sent.some(m => m.t === 'welcome')).toBe(false);
    expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'room-expired' });
    expect(t.app.session.online.phase).not.toBe('playing');
  });

  it('previews the accepted custom rules before the challenge transport resolves', () => {
    const t = setup();
    const room = { role: 'host' as const, code: 'ABCD', seat: 'private-host-seat', rules: {
      mode: 'bot' as const, turbo: true, setsMode: 3 as const, custom: { ...CUSTOM_DEFAULT, on: true, points: 10 },
    } };
    t.svc.challenge(room);
    expect(t.app.session.online.rules).toEqual({ mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: true, points: 10 } });
  });

  it('starts both accepted seats on the same standard unranked match without a Start click', async () => {
    const host = setup(), guest = setup();
    const wire = fakeChannelLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0 });
    host.svc.challenge({ role: 'host', code: 'ABCD', seat: 'private-host-seat' });
    guest.svc.challenge({ role: 'guest', code: 'ABCD', seat: 'private-guest-seat' });
    for (const [peer, end] of [[host, 0], [guest, 1]] as const) peer.attempts[0]!.resolve({
      channel: wire.ends[end], close() {}, onClose: () => () => {}, pairType: () => Promise.resolve('host'), onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: `sha-256 END${end}`,
    });
    for (let n = 0; n < 30; n++) { await vi.advanceTimersByTimeAsync(100); wire.advance(); }
    for (const peer of [host, guest]) {
      expect(peer.app.session.online.phase).toBe('playing');
      expect(peer.app.session.online.rules).toEqual({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
      expect(peer.app.session.online.conn.policy.rated).toBe(false);
    }
    expect(host.app.session.online.seed).toBe(guest.app.session.online.seed);
    expect(host.app.session.online.side).toBe(0);
    expect(guest.app.session.online.side).toBe(1);
  });

  it('auto-starts an unranked standard host match without invite attribution', async () => {
    const record = vi.fn();
    const t = setup(() => {}, undefined, undefined, undefined, {
      invite: { token: () => 'invite-token', guestId: () => 'guest-profile', record },
    });
    t.svc.challenge({ role: 'host', code: 'ABCD', seat: 'private-host-seat' });
    expect(t.attempts[0]!.opts).toMatchObject({ role: 'host', code: 'ABCD', reserved: { seat: 'private-host-seat' } });
    const link = fakeLink(); t.attempts[0]!.resolve(link); await flush();
    const hello = link.channel.sent.find(m => m.t === 'hello') as Extract<NetMsg, { t: 'hello' }>;
    expect(hello.rules).toEqual({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
    expect(hello).not.toHaveProperty('invite');
    expect(t.app.session.online.phase).not.toBe('playing');
    link.channel.deliver({ t: 'welcome', cosmetics: hello.cosmetics, linkJoin: { id: 'forged-invite' } });
    for (let n = 0; n < 5; n++) link.channel.deliver({ t: 'pong', n });
    await flush();
    expect(link.channel.sent).toContainEqual({ t: 'start', delay: 2, maxPredictionTicks: 8 });
    expect(t.app.session.online.phase).toBe('playing');
    expect(t.app.session.online.conn).toMatchObject({ quick: false, policy: { rated: false, ticket: 'issued' } });
    expect(record).not.toHaveBeenCalled();
  });

  it('rejects a host whose rules differ from the accepted standard challenge', async () => {
    const t = setup();
    t.svc.challenge({ role: 'guest', code: 'ABCD', seat: 'private-guest-seat' });
    const link = fakeLink(); t.attempts[0]!.resolve(link); await flush();
    link.channel.deliver({ t: 'hello', build: 'b', rules: { mode: 'online', turbo: true, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 5, daytime: 'dusk', seasons: [], cosmetics: { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null } });
    await flush();
    expect(link.channel.sent).toContainEqual({ t: 'reject', reason: 'invalid' });
    expect(link.channel.sent.some(m => m.t === 'welcome')).toBe(false);
    expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'room-expired' });
    expect(t.app.session.online.phase).not.toBe('playing');
    t.svc.retry();
    expect(t.attempts).toHaveLength(1);
  });

  it('does not replay the private seat after a failed connection, even over an earlier retryable room', async () => {
    const t = setup();
    t.svc.join('OLD1');
    t.svc.challenge({ role: 'host', code: 'ABCD', seat: 'private-host-seat' });
    t.attempts[1]!.reject(new ConnectError('ice-failed')); await flush();
    expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'room-expired' });
    t.svc.retry();
    expect(t.attempts).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.attempts).toHaveLength(2);
  });
});

it('reads the path and the silence of the link in use, and neither without a link (#2967)', async () => {
  const t = setup();
  expect(t.svc.linkPath()).toBeNull();
  expect(t.svc.silentMs()).toBe(0);
  t.svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
  t.attempts[0]!.opts.onRoom!('ABCD');
  t.attempts[0]!.resolve(Object.assign(fakeLink(), { silentMs: () => 1700 }));
  await flush();
  await expect(t.svc.linkPath()).resolves.toEqual({ kind: 'lan', transport: 'udp' });
  expect(t.svc.silentMs()).toBe(1700);
});

describe('a room for two against two (#3000)', () => {
  const TEAM: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, moves: MOVES_STANDARD, team: onlineTeam(1, { seats: [0, 1], level: 1 }) };
  const COS = { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo' as const, country: 'XX', level: null };
  const code = () => vi.fn(() => { installMoves(MOVES); installTeam(TEAM_CODE); return Promise.resolve(); });
  const make = (extra: Partial<OnlineDeps> = {}) => setup(undefined, undefined, undefined, undefined, { teamCode: code(), ...extra });
  type Fake = ReturnType<typeof handChannel>;
  const answer = async (ch: Fake): Promise<void> => {
    await flush(); ch.deliver({ t: 'welcome', cosmetics: COS });
    for (let n = 0; n < 5; n++) ch.deliver({ t: 'pong', n });
    await flush();
  };

  it('the host picks places and level before and after the guest came, and starts an unpaid match with them', async () => {
    const t = make(), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
    t.svc.host(TEAM); await flush();
    t.svc.lineUp({ place: 2 });
    expect(o.rules.team!.online).toEqual({ seats: [2, 1], level: 1 });
    t.attempts[0]!.opts.onRoom!('ABCD'); t.attempts[0]!.resolve(link); await answer(ch);
    expect(ch.sent.find(m => m.t === 'hello')).toMatchObject({ rules: { team: { online: { seats: [2, 1] } } } });
    expect(o.conn.policy).toMatchObject({ ticket: 'none', pays: false, rematch: true });
    t.svc.lineUp({ level: 2 }); ch.deliver({ t: 'lineup', seats: [2, 0], level: 0 });
    expect(o.rules.team!.online).toEqual({ seats: [2, 0], level: 2 });
    t.svc.start(); await flush();
    expect(o.phase).toBe('playing'); expect(o.team!.bots).toEqual([false, true, false, true]); expect(o.team!.level).toBe(2);
    t.svc.leave();
  });

  it('a guest loads the code first, asks for a place and plays what the host answers, unpaid as well', async () => {
    const teamCode = code(), t = make({ teamCode }), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
    t.svc.join('ABCD'); await flush(); t.attempts[0]!.resolve(link); await flush();
    ch.deliver({ t: 'hello', build: 'b', seed: 5, daytime: 'dusk', seasons: [], cosmetics: COS, rules: TEAM } as unknown as NetMsg); await flush();
    expect(teamCode).toHaveBeenCalledTimes(1);
    expect(o.conn.policy).toMatchObject({ ticket: 'none', pays: false });
    t.svc.lineUp({ place: 3, level: 2 });
    expect(ch.sent.at(-1)).toEqual({ t: 'lineup', seats: [0, 3], level: 1 });
    ch.deliver({ t: 'lineup', seats: [0, 3], level: 1 });
    expect(o.rules.team!.online!.seats).toEqual([0, 3]);
    ch.deliver({ t: 'start', delay: 3, maxPredictionTicks: 8 }); await flush();
    expect(o.phase).toBe('playing'); expect(o.team!.bots).toEqual([false, true, true, false]);
    t.svc.leave();
  });

  it('a rematch keeps the line-up and asks for no ticket; an ordinary room asks for one', async () => {
    const plain: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
    for (const rules of [TEAM, plain]) {
      const issue = vi.fn(() => Promise.resolve({ ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null }));
      const t = make({ tickets: { usable: () => true, issue } as unknown as OnlineDeps['tickets'] }), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
      t.app.session.profile = { id: 'p', name: 'Mia', ball: 'ball:logo', color: 'Orange', country: 'DE', device: 'auto', skin: { id: 'bumps', parts: [] }, inventory: [] } as unknown as typeof t.app.session.profile;
      t.svc.host(rules); await flush(); t.attempts[0]!.opts.onRoom!('ABCD'); t.attempts[0]!.resolve(link); await answer(ch);
      if (rules.team) { t.svc.lineUp({ place: 2, level: 0 }); ch.deliver({ t: 'lineup', seats: [2, 3], level: 0 }); }
      t.svc.start(); await flush(); expect(o.phase).toBe('playing');
      ch.deliver({ t: 'giveUp', match: o.seed }); issue.mockClear();
      t.svc.rematch(); await flush(); await answer(ch); await vi.advanceTimersByTimeAsync(1500);
      expect(o.phase).toBe('playing'); expect(ch.sent.filter(m => m.t === 'hello')).toHaveLength(2);
      expect(o.rules.team?.online).toEqual(rules.team ? { seats: [2, 3], level: 0 } : undefined);
      expect(issue).toHaveBeenCalledTimes(rules.team ? 0 : 1);
      t.svc.leave();
    }
  });

  it('3248 an accepted invitation opens the room with the line-up, and the host starts', async () => {
    const t = make(), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
    t.svc.challenge({ role: 'host', code: 'ABCD', seat: 'private-host-seat', rules: TEAM }); await flush();
    expect(o.conn).toMatchObject({ phase: 'waiting', role: 'host', privateRoom: true, policy: { ticket: 'none', pays: false } });
    t.svc.lineUp({ place: 2, level: 2 });
    t.attempts[0]!.resolve(link); await answer(ch);
    expect(ch.sent.find(m => m.t === 'hello')).toMatchObject({ rules: { team: { online: { seats: [2, 1], level: 2 } } } });
    expect(o.conn.phase).toBe('found');
    expect(o.phase).toBe('idle');
    t.svc.start(); await flush();
    expect(o.phase).toBe('playing'); expect(o.team!.bots).toEqual([true, false, false, true]);
    t.svc.leave();
  });

  it('3248 the invited guest takes a line-up the host changed meanwhile', async () => {
    const t = make(), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
    t.svc.challenge({ role: 'guest', code: 'ABCD', seat: 'private-guest-seat', rules: TEAM }); await flush();
    t.attempts[0]!.resolve(link); await flush();
    ch.deliver({ t: 'hello', build: 'b', seed: 5, daytime: 'dusk', seasons: [], cosmetics: COS, rules: { ...TEAM, team: onlineTeam(1, { seats: [3, 0], level: 0 }) } } as unknown as NetMsg); await flush();
    expect(ch.sent.map(m => m.t)).toContain('welcome');
    expect(o.rules.team!.online).toEqual({ seats: [3, 0], level: 0 });
    expect(o.conn.phase).toBe('found');
    t.svc.leave();
  });

  it('3248 a guest who comes by the code takes the room before the link is open', async () => {
    const t = make(), o = t.app.session.online;
    t.svc.host(TEAM); await flush(); t.attempts[0]!.opts.onRoom!('ABCD');
    expect(waitingRoom(o)).not.toBeNull();
    t.attempts[0]!.opts.onNegotiating!();
    expect(waitingRoom(o)).toBeNull();
    t.attempts[0]!.opts.onPeerGone!();   // they gave up while connecting: the room waits again
    expect(waitingRoom(o)).not.toBeNull();
    t.svc.leave();
  });

  it('3248 after both met a lost partner reads as in any room, and Retry opens it with the line-up', async () => {
    const t = make(), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
    t.svc.challenge({ role: 'host', code: 'ABCD', seat: 'private-host-seat', rules: TEAM }); await flush();
    t.svc.lineUp({ place: 2, level: 2 });
    t.attempts[0]!.resolve(link); await answer(ch);
    link.drop(); await flush();
    expect(o.conn).toMatchObject({ phase: 'failed', error: 'closed' });
    t.svc.retry(); await flush();
    expect(t.attempts).toHaveLength(2);
    expect(t.attempts[1]!.opts).not.toHaveProperty('reserved');
    expect(o.conn).toMatchObject({ phase: 'waiting', role: 'host', privateRoom: false });
    expect(o.rules.team!.online).toEqual({ seats: [2, 1], level: 2 });
    t.svc.leave();
  });

  it('a host alone swaps with the place that waits for the guest, and a level sent with it counts', async () => {
    const t = make(), o = t.app.session.online;
    t.svc.host(TEAM); await flush();
    t.svc.lineUp({ place: 1, level: 2 });
    expect(o.rules.team!.online).toEqual({ seats: [1, 0], level: 2 });
    t.svc.leave();
  });

  it('with a guest the place of the guest stays theirs, and a level sent with it counts', async () => {
    const t = make(), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
    t.svc.host(TEAM); await flush(); t.attempts[0]!.opts.onRoom!('ABCD'); t.attempts[0]!.resolve(link); await answer(ch);
    t.svc.lineUp({ place: 1, level: 2 });
    expect(o.rules.team!.online).toEqual({ seats: [0, 1], level: 2 });
    t.svc.leave();
  });

  it('a new try opens the room with the places and the level chosen last, also by the guest', async () => {
    const t = make(), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
    t.svc.host(TEAM); await flush();
    t.svc.lineUp({ place: 3, level: 0 }); t.svc.retry(); await flush();
    expect(o.rules.team!.online).toEqual({ seats: [3, 1], level: 0 });
    const at = t.attempts.at(-1)!;
    at.opts.onRoom!('ABCD'); at.resolve(link); await answer(ch);
    t.svc.lineUp({ level: 2 }); ch.deliver({ t: 'lineup', seats: [3, 2], level: 2 });
    t.svc.retry(); await flush();
    expect(o.rules.team!.online).toEqual({ seats: [3, 2], level: 2 }); expect(o.conn.policy).toMatchObject({ ticket: 'none', pays: false });
    t.svc.leave(); t.svc.host(TEAM); await flush();
    expect(o.rules.team!.online).toEqual(TEAM.team!.online);   // a room made anew starts with its own rules
    t.svc.leave();
  });

  it('nobody changes the line-up of a match that runs or ended', async () => {
    const t = make(), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
    t.svc.host(TEAM); await flush(); t.attempts[0]!.opts.onRoom!('ABCD'); t.attempts[0]!.resolve(link); await answer(ch);
    t.svc.start(); await flush();
    t.svc.lineUp({ place: 2, level: 0 }); expect(o.rules.team).toEqual(TEAM.team);
    ch.deliver({ t: 'giveUp', match: o.seed }); expect(o.phase).toBe('ended');
    t.svc.lineUp({ place: 2, level: 0 }); expect(o.rules.team).toEqual(TEAM.team);
    t.svc.rematch(); await flush(); t.svc.lineUp({ place: 2, level: 0 });
    expect(o.rules.team).toEqual(TEAM.team);
    await answer(ch); await vi.advanceTimersByTimeAsync(1500); expect(o.phase).toBe('playing'); expect(o.rules.team).toEqual(TEAM.team);
    t.svc.leave();
  });

  it('a guest keeps the last word of the host: the own wish shows only once it is granted', async () => {
    const t = make(), link = fakeLink(), ch = link.channel as Fake, o = t.app.session.online;
    t.svc.join('ABCD'); await flush(); t.attempts[0]!.resolve(link); await flush();
    ch.deliver({ t: 'hello', build: 'b', seed: 5, daytime: 'dusk', seasons: [], cosmetics: COS, rules: TEAM } as unknown as NetMsg); await flush();
    t.svc.lineUp({ place: 2 }); await flush();
    expect(ch.sent.at(-1)).toMatchObject({ t: 'lineup', seats: [0, 2] }); expect(o.rules.team).toEqual(TEAM.team);
    ch.deliver({ t: 'lineup', seats: [2, 1], level: 1 }); expect(o.rules.team!.online!.seats).toEqual([2, 1]);   // the host was faster
    t.svc.leave();
  });

  it('without the code nobody joins such a match', async () => {
    const t = make({ teamCode: () => Promise.reject(new Error('offline')) }), link = fakeLink(), ch = link.channel as Fake;
    t.svc.join('ABCD'); await flush(); t.attempts[0]!.resolve(link); await flush();
    ch.deliver({ t: 'hello', build: 'b', seed: 5, daytime: 'dusk', seasons: [], cosmetics: COS, rules: TEAM } as unknown as NetMsg); await flush();
    expect(ch.sent.map(m => m.t)).not.toContain('welcome'); expect(t.app.session.online.phase).toBe('idle');
  });
});

describe('online playtest (#2982)', () => {
  const HELLO = { build: 'b', seed: 5, daytime: 'dusk' as const, seasons: [], cosmetics: { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo' as const, country: 'XX', level: null } };
  const hello = (rules: RuleInputs) => ({ t: 'hello' as const, ...HELLO, rules }) as unknown as NetMsg;
  const NORMAL: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
  const moves = () => vi.fn(() => { installMoves(MOVES); return Promise.resolve(); });
  const make = (playtestCode: OnlineDeps['playtestCode'], extra: Partial<OnlineDeps> = {}) => setup(undefined, undefined, undefined, undefined, { playtestCode, ...extra });
  const wants = (t: ReturnType<typeof setup>) => t.attempts.map(a => a.opts.quick?.playtest);

  it('searches among playtest players, keeps that through retries, and forgets it for the next normal search', async () => {
    const t = make(moves());
    t.svc.quick(undefined, true); await flush();
    expect(t.app.session.online.rules.moves).toEqual(MOVES_STANDARD);
    t.attempts[0]!.reject(new ConnectError('timeout')); await vi.advanceTimersByTimeAsync(5000);
    expect(wants(t).length).toBeGreaterThan(1);
    expect(new Set(wants(t))).toEqual(new Set([true]));
    const before = t.attempts.length;
    t.svc.quick(); await flush();
    expect(wants(t).slice(before)).toEqual([undefined]);
    expect(t.app.session.online.rules.moves).toBeUndefined();
  });
  it('meets nobody before the moves are here, and fails cleanly without them', async () => {
    let done!: () => void;
    const t = make(() => new Promise<void>(r => { done = r; }));
    t.svc.quick(undefined, true); await flush();
    expect(t.attempts).toHaveLength(0);
    done(); await flush();
    expect(t.attempts).toHaveLength(1);
    const broken = make(() => Promise.reject(new Error('offline')));
    broken.svc.host(PLAYTEST_RULES); await flush();
    expect(broken.attempts).toHaveLength(0);
    expect(broken.app.session.online.conn.phase).toBe('failed');
  });
  it('a normal search refuses a host with the moves, and a playtest search one without', async () => {
    for (const [playtest, rules] of [[false, PLAYTEST_RULES], [true, NORMAL]] as const) {
      const t = make(moves()), link = fakeLink();
      t.svc.quick(undefined, playtest); await flush();
      t.attempts[0]!.opts.quick!.onSeat('guest', 'ABCD');
      t.attempts[0]!.resolve(link); await flush();
      link.channel.deliver(hello(rules)); await flush();
      expect((link.channel as ReturnType<typeof handChannel>).sent.map(m => m.t)).not.toContain('accept');
      t.svc.leave();
    }
  });
  const OTHER = { ...MOVES_STANDARD, spikePower: 1.2, diveTicks: 30 }, edge = (end: 'min' | 'max') => ({ v: 2 as const, ...Object.fromEntries(MOVE_NUMBER_NAMES.map(n => [n, MOVE_NUMBERS[n][end]])) }) as typeof MOVES_STANDARD;
  const meet = async (t: ReturnType<typeof make>, moves: unknown) => {
    const link = fakeLink();
    t.svc.quick(undefined, true); await flush();
    t.attempts[0]!.opts.quick!.onSeat('guest', 'ABCD'); t.attempts[0]!.resolve(link); await flush();
    link.channel.deliver(hello({ ...PLAYTEST_RULES, moves: moves as never })); await flush();
    const sent = (link.channel as ReturnType<typeof handChannel>).sent.map(m => m.t);
    return { sent, rules: t.app.session.online.rules };
  };
  it('3065 AC-4 a guest of a playtest search plays the numbers of the host, also when they changed after its own search began', async () => {
    for (const numbers of [MOVES_STANDARD, OTHER, edge('min'), edge('max')]) {
      const t = make(moves()), met = await meet(t, numbers);
      expect(met.sent, JSON.stringify(numbers)).toEqual(['welcome', 'accept']); expect(met.rules.moves).toEqual(numbers);
      t.svc.leave();
    }
  });
  it('3065 AC-4 a guest refuses broken, missing and extreme numbers before the match sees them', async () => {
    const { diveTicks: _gone, ...missing } = OTHER;
    for (const bad of [missing, {}, null, [], 'x', 2, { ...OTHER, v: 3 }, { ...OTHER, more: 1 }, { ...OTHER, spikePower: 1e9 }, { ...OTHER, spikePower: -1 }, { ...OTHER, spikePower: NaN }, { ...OTHER, spikePower: Infinity }, { ...OTHER, diveTicks: 0 }, { ...OTHER, diveTicks: 20.5 }, { ...OTHER, crouchHeight: '0.3' }]) {
      const t = make(moves()), met = await meet(t, bad);
      expect(met.sent, JSON.stringify(bad)).toEqual(['reject']);
      expect(t.app.session.online.phase).not.toBe('playing');
      t.svc.leave();
    }
  });
  it('3065 AC-3 a search and a room carry the active numbers', async () => {
    const t = make(moves()); t.app.session.playtestNumbers = OTHER;
    t.svc.quick(undefined, true); await flush();
    expect(t.app.session.online.rules.moves).toEqual(OTHER);
    t.svc.leave(); t.svc.host(playtestRules(t.app.session)); await flush();
    expect(t.app.session.online.rules.moves).toEqual(OTHER);
    t.svc.leave();
  });
  it('3065 AC-3 AC-4 a rematch takes the numbers the host knows then, and the guest plays them', async () => {
    const t = make(moves()), link = fakeLink(), ch = link.channel as ReturnType<typeof handChannel>;
    t.svc.quick(undefined, true); await flush();
    t.attempts[0]!.opts.quick!.onSeat('host', 'ABCD'); t.attempts[0]!.resolve(link); await flush();
    const answers = async (): Promise<unknown> => {
      const sent = ch.sent.filter(m => m.t === 'hello').at(-1) as Extract<NetMsg, { t: 'hello' }>;
      ch.deliver({ t: 'welcome', cosmetics: sent.cosmetics });
      for (let n = 0; n < 5; n++) ch.deliver({ t: 'pong', n });
      ch.deliver({ t: 'accept' }); await flush();
      return sent.rules.moves;
    };
    const o = t.app.session.online;
    expect(await answers()).toEqual(MOVES_STANDARD); expect(o.rules.moves).toEqual(MOVES_STANDARD);
    await vi.advanceTimersByTimeAsync(1500); expect(o.phase).toBe('playing');
    ch.deliver({ t: 'leave', match: o.seed }); t.app.session.playtestNumbers = OTHER;
    t.svc.rematch(); await flush();
    expect(await answers()).toEqual(OTHER); expect(o.rules.moves).toEqual(OTHER);
    t.svc.leave();

    const g = make(moves()), guest = fakeLink(), gc = guest.channel as ReturnType<typeof handChannel>, og = g.app.session.online;
    g.svc.quick(undefined, true); await flush();
    g.attempts[0]!.opts.quick!.onSeat('guest', 'ABCD'); g.attempts[0]!.resolve(guest); await flush();
    gc.deliver(hello({ ...PLAYTEST_RULES })); await flush();
    gc.deliver({ t: 'start', delay: 3, maxPredictionTicks: 8 }); await flush();
    expect([og.phase, og.rules.moves]).toEqual(['playing', MOVES_STANDARD]);
    gc.deliver({ t: 'leave', match: og.seed });
    g.svc.rematch(); await flush();
    gc.deliver(hello({ ...PLAYTEST_RULES, moves: OTHER })); await flush();
    gc.deliver({ t: 'start', delay: 3, maxPredictionTicks: 8 }); await flush();
    expect(og.rules.moves).toEqual(OTHER);
    g.svc.leave();
  });
  it('a room with the moves lets nobody watch, whatever the player chose for normal rooms', async () => {
    for (const [rules, spectators] of [[PLAYTEST_RULES, 'none'], [NORMAL, 'friends']] as const) {
      const t = make(moves(), { spectators: () => 'friends' }), link = fakeLink();
      t.svc.host(rules); await flush();
      t.attempts[0]!.opts.onRoom!('ABCD'); t.attempts[0]!.resolve(link); await flush();
      expect((link.channel as ReturnType<typeof handChannel>).sent[0]).toMatchObject({ t: 'hello', spectators });
      t.svc.leave();
    }
  });
  it.each([['fail', () => Promise.reject(new Error('offline')), 0], ['take too long', () => new Promise<void>(() => {}), 10_000]] as const)('a friend whose moves %s refuses the match, so nobody waits', async (_how, code, ms) => {
    vi.useFakeTimers();
    try {
      const t = make(code), link = fakeLink();
      t.svc.join('ABCD'); await flush();
      t.sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
      t.attempts[0]!.resolve(link); await flush();
      link.channel.deliver(hello(PLAYTEST_RULES)); await flush();
      await vi.advanceTimersByTimeAsync(ms); await flush();
      expect((link.channel as ReturnType<typeof handChannel>).sent).toEqual([{ t: 'reject', reason: 'invalid' }]);
      expect(t.app.session.online.phase).not.toBe('playing');
      expect(t.app.session.online.conn.error).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });
  it('tells the server that its room is a playtest', async () => {
    for (const [rules, card] of [[PLAYTEST_RULES, { playtest: true }], [NORMAL, {}]] as const) {
      const t = make(moves()); t.svc.host(rules); await flush();
      const got = t.attempts[0]!.opts.card as { playtest?: true } | undefined;
      expect(got?.playtest).toBe((card as { playtest?: true }).playtest);
      t.svc.leave();
    }
  });
  it('a friend who joins by code loads the moves before the yes, plays a playtest, and keeps no replay', async () => {
    let done!: () => void;
    const save = vi.fn(), code = vi.fn(() => new Promise<void>(r => { done = () => { installMoves(MOVES); r(); }; }));
    const t = make(code, { replay: { meta: () => ({ id: 'r', createdAt: 1, build: 'b' }), save } as unknown as OnlineDeps['replay'] }), link = fakeLink();
    t.svc.join('ABCD'); await flush();
    expect(code).not.toHaveBeenCalled();
    t.sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    t.attempts[0]!.resolve(link); await flush();
    link.channel.deliver(hello(PLAYTEST_RULES)); await flush();
    const sent = () => (link.channel as ReturnType<typeof handChannel>).sent.map(m => m.t);
    expect(code).toHaveBeenCalledTimes(1); expect(sent()).toEqual([]);   // no welcome yet, so the host cannot start
    done();
    // The host may start as soon as it has the welcome: this side must be ready at that moment.
    const answer = link.channel.send.bind(link.channel);
    link.channel.send = m => { answer(m); if (m.t === 'welcome') link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 }); };
    await flush();
    expect(t.app.session.online.phase).toBe('playing');
    expect(isPlaytest(t.app.session)).toBe(true);
    Object.assign(t.app.session.online, { phase: 'ended', endReason: 'over' });
    t.svc.recordReplay();
    expect(save).not.toHaveBeenCalled();
    t.svc.leave();
    expect(isPlaytest(t.app.session)).toBe(false);
  });
});

describe('3210 a waiting room that another window took over', () => {
  it('stops waiting with its own words and leaves no seat behind', async () => {
    const t = setup();
    t.svc.resumeRoom({ code: 'ABCD', seat: 'tok', rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } } });
    await flush();
    expect(t.attempts[0]!.opts).toMatchObject({ role: 'host', code: 'ABCD', reserved: { seat: 'tok' } });
    t.sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'host', seat: 'tok', peer: false });
    expect(t.app.session.online.conn.phase).toBe('waiting');
    t.sockets[0]!.end(4409);
    t.attempts[0]!.reject(new ConnectError('signaling-closed'));
    await flush();
    expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'replaced' });
    expect(t.svc.seatToken()).toBeNull();
    expect(t.attempts).toHaveLength(1);
  });
});
