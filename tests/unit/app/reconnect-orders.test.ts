import { createFxState } from '../../../src/fx/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOnlineService, type OnlineService } from '../../../src/app/online-service';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { onlineMatch } from '../../../src/game/online-match';
import { createAppState, type AppState } from '../../../src/game/state';
import { Net, netPeerConnection, type Side } from './online-net';
import { connectPeer } from '../../../src/net/webrtc';
import { seededRng } from '../../../src/sim/rng';

const RULES = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } };

async function match(stun: string[] | null = null) {
  const net = new Net();
  net.stun = stun;
  vi.stubGlobal('RTCPeerConnection', netPeerConnection(net));
  const make = (side: Side, seed: number) => {
    const app: AppState = createAppState({ createFxState, rng: seededRng(seed) });
    const svc: OnlineService = createOnlineService({
      app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(seed + 1), openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {},
      net: { connectSignaling: () => net.connectSignaling(side), connectPeer, certificate: () => Promise.resolve({ print: side === 'host' ? '01' : '02' } as unknown as RTCCertificate) },
    });
    return { app, svc, o: app.session.online, c: app.session.online.conn };
  };
  const host = make('host', 1), guest = make('guest', 11);
  /** Time passes; both judge their deadlines, as `tickOnline` does every tick. */
  const advance = async (ms: number, step = 50) => {
    for (let t = 0; t < ms; t += step) {
      await vi.advanceTimersByTimeAsync(step);
      onlineMatch(host.app).checkDeadlines(); onlineMatch(guest.app).checkDeadlines();
    }
  };
  host.svc.host(RULES);
  await advance(100);
  guest.svc.join(host.c.code);
  await advance(2000);
  expect(host.c.phase).toBe('found');
  host.svc.start();
  await advance(200);
  expect([host.o.phase, guest.o.phase]).toEqual(['playing', 'playing']);
  const phases = () => [host.o.phase, guest.o.phase];
  /** Ends the match for both as `disconnected` with both still in the room: signaling worked, ICE did not (`ready` was heard). */
  const windowLapses = async () => {
    net.iceOpen = false;
    net.cut('guest'); net.cut('host');
    await advance(60_100, 500);
    expect(phases()).toEqual(['ended', 'ended']);
    expect([host.o.endReason, guest.o.endReason]).toEqual(['disconnected', 'disconnected']);
    await advance(1000);   // the last attempts are over
    net.iceOpen = true;
  };
  return { net, host, guest, advance, phases, windowLapses };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('a reconnect keeps the STUN server (#2935)', () => {
  const one = ['stun:one.test:3478', 'stun:two.test:3478'];
  /** The STUN entry of the connection each side plays on. */
  const used = (net: Net) => [net.ends!.host, net.ends!.guest].map(end => end.config?.iceServers?.map(s => s.urls).filter(urls => /^stun:/.test(String(urls))));
  it('on the open sockets, which hear it only once', async () => {
    const { net, advance, phases } = await match(one);
    const first = net.ends, sockets = net.sockets.length;
    expect(used(net)).toEqual([[one], [one]]);
    net.cut('host'); net.cut('guest');
    await advance(3000);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(net.ends!.host).not.toBe(first!.host);
    expect(net.sockets).toHaveLength(sockets);
    expect(used(net)).toEqual([[one], [one]]);
  });
  it('on a new socket, which names the one in force now', async () => {
    const { net, advance, phases } = await match(one);
    net.stun = ['stun:new.test'];
    net.killSocket('host');
    net.cut('host'); net.cut('guest');
    await advance(3000);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(used(net)).toEqual([[['stun:new.test']], [one]]);
  });
  it('on a new socket of a server that names none: the page keeps the one it knows', async () => {
    const { net, advance, phases } = await match(one);
    net.stun = null;
    net.killSocket('host');
    net.cut('host'); net.cut('guest');
    await advance(3000);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(used(net)).toEqual([[one], [one]]);
  });
});

describe('the host tells the server when the match runs (issue 919)', () => {
  it('says lobby when the room opens and running when the match begins', async () => {
    const { net } = await match();
    expect(net.matchSent).toEqual([false, true]);
  });
  it('re-states running when it rejoins on a new socket during the match', async () => {
    const { net, advance, phases } = await match();
    net.killSocket('host');
    net.cut('host'); net.cut('guest');
    await advance(3000);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(net.matchSent).toEqual([false, true, true]);
  });
  it('says the match stopped when it ends', async () => {
    const { net, windowLapses } = await match();
    await windowLapses();
    expect(net.matchSent).toEqual([false, true, false]);
  });
});

describe('reconnect inside the window, both sockets alive', () => {
  it('the guest notices first, the host 2 s later', async () => {
    const { net, advance, phases } = await match();
    net.cut('guest');
    await advance(2000);
    net.cut('host');
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('the host notices first, the guest 2 s later', async () => {
    const { net, advance, phases } = await match();
    net.cut('host');
    await advance(2000);
    net.cut('guest');
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('both notice at once', async () => {
    const { net, advance, phases } = await match();
    net.cut('guest'); net.cut('host');
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('a second drop right after the first recovers too', async () => {
    const { net, advance, phases } = await match();
    net.cut('guest'); net.cut('host');
    await advance(1000);
    net.cut('host'); net.cut('guest');
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
});

describe('reconnect inside the window, the host socket dies', () => {
  it('before the guest says ready: the relay finds nobody, the host joins and hears ready', async () => {
    const { net, advance, phases } = await match();
    net.killSocket('host');
    net.cut('guest'); net.cut('host');
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('after the guest\'s ready reached the old socket: the guest says it again on peer-joined', async () => {
    const { net, advance, phases, host } = await match();
    net.cut('guest');
    await advance(100);   // ready relayed to the host's still registered socket
    net.killSocket('host');
    await advance(100);   // the guest hears peer-left and keeps listening
    net.cut('host');
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(host.o.reconnectSince).toBeNull();
  });
  it('and the server still holds it: the host gets its seat on the new socket at once (#2931)', async () => {
    const { net, advance, phases } = await match();
    const release = net.killSocket('host', { zombie: true });
    net.cut('guest'); net.cut('host');
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
    release();
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
});

describe('reconnect inside the window, the guest socket dies', () => {
  it('the server hears at once: the guest joins and says ready', async () => {
    const { net, advance, phases } = await match();
    net.killSocket('guest');
    net.cut('guest'); net.cut('host');
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('the server still holds it: the guest gets its seat on the new socket at once (#2931)', async () => {
    const { net, advance, phases } = await match();
    const release = net.killSocket('guest', { zombie: true });
    net.cut('host'); net.cut('guest');
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
    release();
    await advance(1000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
});

describe('reconnect inside the window, both sockets die', () => {
  it('both come back at once, the host\'s old socket still held: one is let in, the other when the slot is free', async () => {
    const { net, advance, phases } = await match();
    const release = net.killSocket('host', { zombie: true });
    net.killSocket('guest');
    net.cut('host'); net.cut('guest');
    await advance(12_000);
    release();
    await advance(4500);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('the host comes back beside its own old socket before the guest: it sits in the guest seat and still offers', async () => {
    const { net, advance, phases, guest } = await match();
    net.killSocket('guest');
    const release = net.killSocket('host', { zombie: true });
    net.cut('host');
    // The guest stays away for now: its link is still up as far as it knows, so the host's new socket takes the guest seat.
    await advance(1000);
    expect(guest.o.phase).toBe('playing');
    net.cut('guest');
    await advance(1000);
    release();
    await advance(2000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('the guest comes back beside its own old socket while the host is gone: it sits in the host seat and still listens', async () => {
    const { net, advance, phases, host } = await match();
    net.killSocket('host');
    const release = net.killSocket('guest', { zombie: true });
    net.cut('guest');
    await advance(1000);
    expect(host.o.phase).toBe('playing');
    net.cut('host');
    await advance(1000);
    release();
    await advance(2000);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('the room is gone: both end disconnected and rematch stays unavailable', async () => {
    const { net, advance, phases, host, guest } = await match();
    net.killSocket('host'); net.killSocket('guest');
    net.cut('host'); net.cut('guest');
    await advance(60_100, 500);
    expect(phases()).toEqual(['ended', 'ended']);
    expect(host.o.endReason).toBe('disconnected');
    const socketCount = net.sockets.length, pcCount = net.nextPc;
    host.svc.rematch(); guest.svc.rematch();
    await advance(1000);
    expect(phases()).toEqual(['ended', 'ended']);
    expect([host.o.connectionAlive, guest.o.connectionAlive]).toEqual([false, false]);
    expect([host.c.error, guest.c.error]).toEqual([null, null]);
    expect([host.c.rematch.mine, guest.c.rematch.mine]).toEqual([false, false]);
    expect([net.sockets.length, net.nextPc]).toEqual([socketCount, pcCount]);
  });
});

describe('a stranger tries the freed guest seat (issue 710, 815)', () => {
  it('the server refuses the stranger with `full` and the real guest gets its seat back', async () => {
    const { net, advance, phases, host } = await match();
    net.killSocket('guest');
    // Someone with the room code joins first, without the seat token.
    const strangerSocket = net.connectSignaling('guest');
    let opened = false, refused: unknown;
    void connectPeer({ role: 'guest', code: host.c.code, signaling: strangerSocket, iceServers: [], timeoutMs: 60_000, keepSignaling: true,
      rejoin: { reuse: false }, certificate: { print: '03' } as unknown as RTCCertificate })
      .then(() => { opened = true; }, e => { refused = e; });
    net.cut('guest'); net.cut('host');
    await advance(2000);
    expect(opened).toBe(false);
    expect(refused).toMatchObject({ reason: 'full' });
    expect(phases()).toEqual(['playing', 'playing']);
  });
});

describe('new room after the reconnect window lapsed', () => {
  it.each([['host', 'guest'], ['guest', 'host']] as const)('%s asks first, %s 30 s later: neither can restart the disconnected match', async (first, second) => {
    const t = await match();
    await t.windowLapses();
    const sockets = t.net.sockets.length, pcs = t.net.nextPc;
    t[first].svc.rematch();
    await t.advance(30_000, 500);
    expect(t.phases()).toEqual(['ended', 'ended']);
    t[second].svc.rematch();
    await t.advance(1500);
    expect(t.phases()).toEqual(['ended', 'ended']);
    expect([t.host.c.rematch.mine, t.guest.c.rematch.mine]).toEqual([false, false]);
    expect([t.host.o.connectionAlive, t.guest.o.connectionAlive]).toEqual([false, false]);
    expect([t.net.sockets.length, t.net.nextPc]).toEqual([sockets, pcs]);
  });

  it('both ask at once: no reconnect attempt or late resurrection, however long they wait', async () => {
    const { net, host, guest, advance, phases, windowLapses } = await match();
    await windowLapses();
    const sockets = net.sockets.length, pcs = net.nextPc;
    host.svc.rematch(); guest.svc.rematch();
    await advance(120_000, 1000);
    expect(phases()).toEqual(['ended', 'ended']);
    expect([host.c.rematch.mine, guest.c.rematch.mine]).toEqual([false, false]);
    expect([host.o.endReason, guest.o.endReason]).toEqual(['disconnected', 'disconnected']);
    expect([net.sockets.length, net.nextPc]).toEqual([sockets, pcs]);
  });

  it.each(['host', 'guest'] as const)('a dead %s signaling socket is not reopened for rematch', async side => {
    const t = await match();
    await t.windowLapses();
    t.net.killSocket(side);
    const sockets = t.net.sockets.length, pcs = t.net.nextPc;
    t.host.svc.rematch(); t.guest.svc.rematch();
    await t.advance(10_000, 200);
    expect(t.phases()).toEqual(['ended', 'ended']);
    expect([t.host.c.rematch.mine, t.guest.c.rematch.mine]).toEqual([false, false]);
    expect([t.net.sockets.length, t.net.nextPc]).toEqual([sockets, pcs]);
  });

  it.each(['host', 'guest'] as const)('freeing a zombie %s signaling seat after expiry cannot revive the match', async side => {
    const t = await match();
    await t.windowLapses();
    const release = t.net.killSocket(side, { zombie: true });
    const sockets = t.net.sockets.length, pcs = t.net.nextPc;
    t.host.svc.rematch(); t.guest.svc.rematch();
    await t.advance(20_000, 200);
    release();
    await t.advance(10_000, 200);
    expect(t.phases()).toEqual(['ended', 'ended']);
    expect([t.host.c.rematch.mine, t.guest.c.rematch.mine]).toEqual([false, false]);
    expect([t.net.sockets.length, t.net.nextPc]).toEqual([sockets, pcs]);
  });
});

describe('one side still in its reconnect window after the other expired', () => {
  it.each([['host', 'guest'], ['guest', 'host']] as const)('%s cannot rematch or revive the %s still waiting for frames', async (asker, other) => {
    const t = await match();
    t.net.iceOpen = false;
    t.net.cut(asker);
    await t.advance(60_200, 500);
    expect(t[asker].o.phase).toBe('ended');
    expect(t[other].o.phase).toBe('playing');
    t.net.iceOpen = true;
    t.net.cut(other);
    await t.advance(1000);
    t[asker].svc.rematch();
    await t.advance(1500);
    expect(t[asker].o.phase).toBe('ended');
    expect(t[other].o.phase).toBe('reconnecting');
    t[other].svc.rematch();
    await t.advance(60_000, 500);
    expect(t.phases()).toEqual(['ended', 'ended']);
    expect([t.host.o.endReason, t.guest.o.endReason]).toEqual(['disconnected', 'disconnected']);
    expect([t.host.c.rematch.mine, t.guest.c.rematch.mine]).toEqual([false, false]);
    expect([t.host.o.connectionAlive, t.guest.o.connectionAlive]).toEqual([false, false]);
  });
});

describe('how long the match stands still (issue 2931)', () => {
  type Rig = Awaited<ReturnType<typeof match>>;
  /** Time from now until both sides play over a link that carries messages. */
  async function standstill({ net, advance, phases }: Rig, limit = 40_000): Promise<number> {
    for (let ms = 0; ms < limit; ms += 50) {
      const p = net.pair!;
      const live = !p.host.held && !p.host.severed && p.host.readyState === 'open' && p.guest.readyState === 'open';
      if (live && phases().every(x => x === 'playing')) return ms;
      await advance(50);
    }
    return limit;
  }

  it('changes to a new link about 1 s after the first side sees the loss', async () => {
    const rig = await match();
    rig.net.losePath();
    const ms = await standstill(rig);
    expect(ms).toBeGreaterThan(6400);
    expect(ms).toBeLessThan(7000);
  });

  it.each(['host', 'guest'] as const)('changes within 2 s when the %s left its network: its socket dies at once, the server still holds the old one', async side => {
    const rig = await match(), { net } = rig;
    // The ticks of a running match: the last ones still arrive after the socket died.
    const talk = setInterval(() => { net.pair!.host.send('{}'); net.pair!.guest.send('{}'); }, 16);
    await rig.advance(500);
    rig.net.losePath();
    const release = rig.net.killSocket(side, { zombie: true });
    setTimeout(release, 20_000);   // the server gives the dead socket up after two pings
    expect(await standstill(rig)).toBeLessThan(2000);
    await rig.advance(21_000);
    clearInterval(talk);
    expect(rig.phases()).toEqual(['playing', 'playing']);
  });

  it('replaces a socket that looks open but is dead, once a new one opens', async () => {
    const { net, advance, phases } = await match();
    net.sockets.filter(s => s.side === 'guest').at(-1)!.mute = true;
    net.cut('host'); net.cut('guest');
    await advance(4500);
    expect(phases()).toEqual(['playing', 'playing']);
  });

  it('never gives up its seat by itself while its device reaches no server (the ping limit of the server, which may, is not in this rig)', async () => {
    const { net, advance } = await match();
    const seated = net.sockets.filter(s => s.side === 'guest').at(-1)!;
    net.offline.add('guest');
    seated.mute = true;
    net.cut('host'); net.cut('guest');
    await advance(59_000, 500);
    expect(net.rooms.has(seated.member)).toBe(true);
  });

  it.each([1000, 2000, 3000, 6000])('keeps the link through a gap of %i ms and opens no other connection', async gap => {
    const rig = await match();
    const { net, advance, phases } = rig, connections = net.nextPc, sockets = net.sockets.length, pair = net.pair;
    const heal = net.losePath();
    await advance(gap);
    expect(phases()).toEqual(['playing', 'playing']);
    heal();
    await advance(5000);
    expect(phases()).toEqual(['playing', 'playing']);
    expect([net.nextPc, net.sockets.length]).toEqual([connections, sockets]);
    expect(net.pair).toBe(pair);
  });

  it('drops the prepared connection when the old path comes back first', async () => {
    const { net, advance, phases } = await match();
    const pair = net.pair;
    net.iceOpen = false;   // the new path does not open
    const heal = net.losePath();
    await advance(7500);
    expect(phases()).toEqual(['playing', 'playing']);
    const tried = net.nextPc;
    heal();
    net.iceOpen = true;
    await advance(20_000);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(net.pair).toBe(pair);
    expect(net.nextPc).toBe(tried);
  });

  it('comes together again when one side has changed over and the other one went back to the old path', async () => {
    const { net, advance, phases } = await match();
    const heal = net.losePath();
    await advance(6550);
    heal();
    await advance(3000);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(net.pair!.host.readyState).toBe('open');
    expect(net.pair!.guest.readyState).toBe('open');
  });

  it.each([9550, 9800, 10_500, 11_300])('comes together again at once when the path returns after %i ms: one side gave the link up, the other had not or only just', async gap => {
    const rig = await match(), { net, advance, phases } = rig;
    net.iceOpen = false;   // no other path either
    const heal = net.losePath();
    await advance(gap);
    heal(); net.openIce();
    expect(await standstill(rig)).toBeLessThan(1000);
    await advance(20_000);
    expect(phases()).toEqual(['playing', 'playing']);
    // The next loss: nothing old is left that the host could wait for.
    net.losePath();
    expect(await standstill(rig)).toBeLessThan(7000);
  });

  it('the host asks again when the guest it heard before stopped listening', async () => {
    const rig = await match(), { net, advance } = rig;
    net.iceOpen = false;
    const heal = net.losePath();
    await advance(7500);   // both prepare, the host heard `ready`
    heal();   // both go back to the old path; the prepared connection never opened
    await advance(20_000);   // the guest's try is over too
    net.waiting = []; net.iceOpen = true;
    net.losePath();
    expect(await standstill(rig)).toBeLessThan(7000);
  });

  describe('a dead socket of a match the player left', () => {
    /** The guest's network hangs: its socket looks open, the link is gone, and it leaves the match while it looks for the host. */
    async function leftHanging(closeAfter: number) {
      const rig = await match(), { net, advance, guest } = rig;
      net.closeAfter = closeAfter;
      net.sockets.filter(s => s.side === 'guest').at(-1)!.mute = true;
      net.cut('host'); net.cut('guest');
      await advance(2500);   // the wait for relay credentials is over, the 3 s for an answer of the server are not
      guest.svc.leave();
      await advance(100);
      return { ...rig, before: net.sockets.length };
    }
    const own = (net: Net) => net.sockets.filter(s => s.side === 'guest');
    it.each([2500, 4000, 10_000])('leaves the new room alone (the old socket reports its close after %i ms)', async closeAfter => {
      const { net, advance, guest, before } = await leftHanging(closeAfter);
      guest.svc.host(RULES);
      await advance(200);
      const code = guest.c.code, socket = own(net).at(-1)!;
      expect(code).toMatch(/^[A-Z0-9]{4}$/);
      await advance(15_000);
      expect([guest.c.code, guest.c.phase, socket.ended, net.rooms.has(socket.member)]).toEqual([code, 'waiting', false, true]);
      expect(net.sockets.slice(before).filter(s => s.side === 'guest')).toEqual([socket]);
    });
    it.each([2500, 4000, 10_000])('leaves the new search alone (the old socket reports its close after %i ms)', async closeAfter => {
      const { net, advance, guest, before } = await leftHanging(closeAfter);
      guest.svc.quick();
      await advance(200);
      const socket = own(net).at(-1)!, phase = guest.c.phase;
      await advance(12_000);
      expect([guest.c.phase, socket.ended]).toEqual([phase, false]);
      expect(net.sockets.slice(before).filter(s => s.side === 'guest')).toEqual([socket]);
    });
  });

  it.each([['host', true], ['guest', true], ['host', false], ['guest', false]] as const)('the first new connection has the relay on both sides when the %s comes back on a new socket (the server still holds the old one: %s)', async (side, zombie) => {
    const rig = await match(), { net } = rig;
    expect([net.ends!.host.relay, net.ends!.guest.relay]).toEqual([true, true]);
    await rig.advance(20_000);
    const before = net.nextPc;
    net.turnAsks.length = 0;
    net.losePath();
    net.killSocket(side, { zombie });
    expect(await standstill(rig)).toBeLessThan(3000);
    expect(net.nextPc - before).toBeLessThanOrEqual(3);   // the host offers once; the guest may listen twice
    expect([net.ends!.host.relay, net.ends!.guest.relay]).toEqual([true, true]);
    expect(net.turnAsks.filter(a => !a.served)).toEqual([]);
    expect(net.turnAsks.length).toBeLessThanOrEqual(2);
  });

  it('lets a slow new socket finish: it opens after 5 s, and no other one is opened meanwhile', async () => {
    const { net, advance, phases } = await match(), before = net.sockets.length;
    net.sockets.filter(s => s.side === 'guest').at(-1)!.mute = true;
    net.openAfter.guest = 5000;
    net.cut('host'); net.cut('guest');
    await advance(9000);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(net.sockets.length - before).toBe(1);
  });

  describe('during the change-over', () => {
    /** The path is gone, both sides prepare another connection, and the match still counts the old one. */
    async function preparing() {
      const rig = await match(), { net, advance, phases, host, guest } = rig;
      net.iceOpen = false;
      const old = net.pair, heal = net.losePath();
      await advance(7500);
      expect(phases()).toEqual(['playing', 'playing']);
      expect(net.waiting.length).toBeGreaterThan(0);
      return { ...rig, old, heal, on: { host: onlineMatch(host.app), guest: onlineMatch(guest.app) } };
    }
    it.each(['host', 'guest'] as const)('a pause of the %s goes over to the new connection', async side => {
      const { net, advance, phases, on, old } = await preparing();
      on[side].pause('menu');
      net.openIce();
      await advance(3000);
      expect(net.pair).not.toBe(old);
      expect(phases()).toEqual(side === 'host' ? ['paused-local', 'paused-remote'] : ['paused-remote', 'paused-local']);
      on[side].resume();
      await advance(5000);
      expect(phases()).toEqual(['playing', 'playing']);
    });
    it.each(['host', 'guest'] as const)('the %s gives up: the match ends for both and stays ended', async side => {
      const { net, advance, phases, on } = await preparing();
      expect(on[side].giveUp()).toBe(true);
      net.openIce();
      await advance(70_000, 500);
      expect(phases()).toEqual(['ended', 'ended']);
    });
    it('a rematch after a match that ended then starts on a working link', async () => {
      const { net, advance, phases, on, heal, host, guest } = await preparing();
      expect(on.guest.giveUp()).toBe(true);
      heal(); net.openIce();
      await advance(3000);
      expect(phases()).toEqual(['ended', 'ended']);
      const seed = host.o.seed;
      host.svc.rematch(); guest.svc.rematch();
      await advance(6000);
      expect(phases()).toEqual(['playing', 'playing']);
      expect(host.o.seed).toBe(guest.o.seed);
      expect(host.o.seed).not.toBe(seed);
      expect([net.pair!.host.readyState, net.pair!.guest.readyState]).toEqual(['open', 'open']);
    });
  });

  it('keeps the link when only the signaling sockets die (a server restart)', async () => {
    const { net, advance, phases } = await match();
    const connections = net.nextPc;
    const talk = setInterval(() => { net.pair!.host.send('{}'); net.pair!.guest.send('{}'); }, 100);   // the ticks of a running match
    net.killSocket('host'); net.killSocket('guest');
    await advance(5000);
    clearInterval(talk);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(net.nextPc).toBe(connections);
  });
});
