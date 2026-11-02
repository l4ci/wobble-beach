import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOnlineService, HOST_WAIT_MS, type OnlineService } from '../../../src/app/online-service';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { createAppState, type AppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { ConnectError, type ConnectOptions, type PeerLink } from '../../../src/net/webrtc';
import { startOnline } from '../../../src/game/online';
import { onlineMatchLog } from '../../../src/game/online-log';
import { handChannel } from '../net/fake-channel';
import { fakeSignaling, type FakeSignaling } from '../net/fake-webrtc';

interface Attempt { opts: ConnectOptions; resolve(l: PeerLink): void; reject(e: unknown): void }

function fakeLink(): PeerLink & { drop(): void } {
  const cbs: Array<() => void> = [];
  return { channel: handChannel(), close() { for (const cb of cbs.splice(0)) cb(); }, onClose(cb) { cbs.push(cb); return () => {}; }, pairType: () => Promise.resolve('host'), drop() { for (const cb of cbs.splice(0)) cb(); } };
}

function setup(download: (name: string, text: string) => void = () => {}) {
  const attempts: Attempt[] = [];
  const sockets: FakeSignaling[] = [];
  const app: AppState = createAppState({ rng: seededRng(1), ballStyleCount: 14 });
  const svc: OnlineService = createOnlineService({
    app, signalUrl: 'ws://x', iceServers: [], build: () => 'b', now: () => Date.now(), rng: seededRng(2), ballStyleCount: 14, openMatch() {}, changed() {}, download,
    net: {
      connectSignaling: () => { const s = fakeSignaling(); sockets.push(s); return s; },
      connectPeer: opts => new Promise<PeerLink>((resolve, reject) => { attempts.push({ opts, resolve, reject }); }),
    },
  });
  return { app, svc, attempts, sockets };
}
const flush = () => vi.advanceTimersByTimeAsync(0);

/** A guest session whose match ended `disconnected`: the link is dead, the signaling socket is still in the room. */
async function disconnectedGuest() {
  const t = setup();
  t.svc.join('ABCD');
  t.sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
  const link = fakeLink();
  t.attempts[0]!.resolve(link);
  await flush();
  const o = t.app.session.online;
  o.conn.phase = 'idle'; o.phase = 'ended'; o.endReason = 'disconnected';
  link.drop();
  return t;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('rematch after disconnected', () => {
  it('keeps waiting under the same code, however long the other side takes; only a gone room ends it', async () => {
    const { app, svc, attempts, sockets } = await disconnectedGuest();
    const c = app.session.online.conn;
    svc.rematch();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]!.opts).toMatchObject({ role: 'guest', code: 'ABCD', timeoutMs: HOST_WAIT_MS, rejoin: { reuse: true } });
    expect(sockets).toHaveLength(1);
    attempts[1]!.reject(new ConnectError('timeout'));
    await vi.advanceTimersByTimeAsync(7000);
    expect(attempts).toHaveLength(3);
    expect([c.error, c.rematch.mine]).toEqual([null, true]);
    attempts[2]!.reject(new ConnectError('not-found'));
    await flush();
    expect([c.error, c.rematch.mine]).toEqual(['room-gone', false]);
  });
});

describe('the socket of a rejoin', () => {
  it('counts as a member only once the server seated it: after `full` it joins again', async () => {
    const { svc, attempts, sockets } = await disconnectedGuest();
    sockets[0]!.end();   // the socket dies: the rematch needs a new one
    svc.rematch();
    expect(sockets).toHaveLength(2);
    expect(attempts[1]!.opts.rejoin).toMatchObject({ reuse: false });
    attempts[1]!.reject(new ConnectError('full'));
    await vi.advanceTimersByTimeAsync(7000);
    expect(attempts[2]!.opts.rejoin).toMatchObject({ reuse: false });   // not a member, though open
    expect(sockets).toHaveLength(2);
    sockets[1]!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    attempts[2]!.reject(new ConnectError('timeout'));
    await vi.advanceTimersByTimeAsync(7000);
    expect(attempts[3]!.opts.rejoin).toMatchObject({ reuse: true });
  });
});

describe('a stale reconnect', () => {
  it('whose retry delay outlives the session makes no further attempt and closes nothing of the next session', async () => {
    const { app, svc, attempts, sockets } = await disconnectedGuest();
    svc.rematch();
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
  it('settling after the player left and started another room does not close the new room\'s socket', async () => {
    const { app, svc, attempts, sockets } = await disconnectedGuest();
    svc.rematch();
    svc.leave();
    expect(sockets[0]!.closeCalled).toBe(true);
    svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
    expect(sockets).toHaveLength(2);
    attempts[1]!.reject(new ConnectError('timeout'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(sockets[1]!.closeCalled).toBe(false);
    expect(app.session.online.conn.role).toBe('host');
  });
});

describe('exportLog (AC-6)', () => {
  const hs = { rules: { mode: 'online' as const, turbo: true, setsMode: 3 as const, custom: { ...CUSTOM_DEFAULT } }, seed: 4242, ballStyle: 2, delay: 3, cosmetics: [{ name: 'A', color: 'Orange', skin: { id: 'bumps', parts: [] } }, { name: 'B', color: 'Blau', skin: { id: 'bumps', parts: [] } }] as [never, never] };
  it('hands one parsable JSON file named after the seed and the side to download', () => {
    const files: Array<[string, string]> = [];
    const { app, svc } = setup((name, text) => { files.push([name, text]); });
    svc.exportLog();
    expect(files).toEqual([]);   // no match: nothing to save
    startOnline(app, { result: hs, side: 1, channel: handChannel(), build: 'b' });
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
