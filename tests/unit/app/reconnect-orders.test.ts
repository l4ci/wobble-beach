import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRooms, type Member } from '../../../packages/server/src/rooms';
import { createOnlineService, HOST_WAIT_MS, type OnlineService } from '../../../src/app/online-service';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { checkDeadlines } from '../../../src/game/online';
import { createAppState, type AppState } from '../../../src/game/state';
import { parseClientMsg, parseServerMsg, type ServerMsg } from '../../../src/net/signal-protocol';
import type { Signaling } from '../../../src/net/signaling';
import { connectPeer } from '../../../src/net/webrtc';
import { seededRng } from '../../../src/sim/rng';

/**
 * Host and guest as two whole online services over the real `connectPeer`, the real rooms and the real wire format;
 * only the sockets and the PeerConnection are fakes. Every message takes `LATENCY` and stays in order per direction.
 * Each test pins one order of events of the reconnect.
 */
const LATENCY = 10;
type Side = 'host' | 'guest';

class NetChannel extends EventTarget {
  readyState: 'connecting' | 'open' | 'closed' = 'connecting';
  peer: NetChannel | null = null;
  /** The network between the two is gone: nothing gets through, not even the close. */
  severed = false;
  send(data: string): void {
    const to = this.peer;
    if (!to || this.severed) return;
    setTimeout(() => { if (!this.severed && to.readyState === 'open') to.dispatchEvent(Object.assign(new Event('message'), { data })); }, LATENCY);
  }
  close(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
    const to = this.peer;
    if (to && !this.severed) setTimeout(() => to.close(), LATENCY);
  }
  open(): void { this.readyState = 'open'; this.dispatchEvent(new Event('open')); }
}

function netPeerConnection(net: Net) {
  return class NetPC extends EventTarget {
    static byId = new Map<number, NetPC>();
    readonly id = net.nextPc++;
    closed = false;
    iceConnectionState: RTCIceConnectionState = 'new';
    state: 'stable' | 'have-local-offer' = 'stable';
    remote: number | null = null;
    dc: NetChannel | null = null;
    constructor() { super(); NetPC.byId.set(this.id, this); }
    live(): void { if (this.closed) throw new Error('InvalidStateError: closed'); }
    createDataChannel(): NetChannel { return (this.dc = new NetChannel()); }
    async createOffer() { this.live(); return { type: 'offer', sdp: `o:${this.id}` }; }
    async createAnswer() { this.live(); return { type: 'answer', sdp: `a:${this.remote}:${this.id}` }; }
    async setLocalDescription(d: { type: string }) {
      this.live();
      if (d.type === 'offer') this.state = 'have-local-offer';
      setTimeout(() => {
        if (!this.closed) this.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: { toJSON: () => ({ pc: this.id }) } }));
      }, LATENCY);
    }
    async setRemoteDescription(d: { type: string; sdp: string }) {
      this.live();
      const [, a, b] = d.sdp.split(':');
      if (d.type === 'offer') {
        if (this.remote !== null) throw new Error('InvalidStateError: offer on a negotiated connection');
        this.remote = Number(a);
        return;
      }
      if (this.state !== 'have-local-offer') throw new Error('InvalidStateError: answer without an offer');
      this.state = 'stable';
      this.remote = Number(b);
      // An answer to another offer leaves ICE with the wrong credentials: it never connects.
      if (Number(a) === this.id) setTimeout(() => this.pairWith(NetPC.byId.get(Number(b))), LATENCY);
    }
    async addIceCandidate(c: { pc: number }) {
      this.live();
      if (c.pc !== this.remote) throw new Error('OperationError: unknown ufrag');
    }
    pairWith(other: NetPC | undefined): void {
      if (!net.iceOpen || this.closed || !other || other.closed || !this.dc) return;
      const incoming = new NetChannel();
      this.dc.peer = incoming; incoming.peer = this.dc;
      other.dc = incoming;
      net.pair = { host: this.dc, guest: incoming };
      other.dispatchEvent(Object.assign(new Event('datachannel'), { channel: incoming }));
      this.dc.open(); incoming.open();
    }
    async getStats() { return new Map(); }
    close(): void { this.closed = true; this.iceConnectionState = 'closed'; this.dc?.close(); }
  };
}

interface NetSocket extends Signaling { member: Member; side: Side; ended: boolean }

class Net {
  nextPc = 1;
  iceOpen = true;
  pair: Record<Side, NetChannel> | null = null;
  rooms = createRooms({ now: () => Date.now(), idleMs: 5 * 60_000 });
  sockets: NetSocket[] = [];
  connectSignaling(side: Side): Signaling {
    const messageCbs = new Set<(m: ServerMsg) => void>();
    const closeCbs = new Set<() => void>();
    const end = () => {
      if (s.ended) return;
      s.ended = true;
      for (const cb of [...closeCbs]) cb();
    };
    const member: Member = {
      send: msg => {
        const raw = JSON.stringify(msg);
        setTimeout(() => { if (!s.ended) { const m = parseServerMsg(raw)!; for (const cb of [...messageCbs]) cb(m); } }, LATENCY);
      },
    };
    const s: NetSocket = {
      member, side, ended: false,
      send: msg => {
        const raw = JSON.stringify(msg);
        setTimeout(() => this.serverGot(s, raw), LATENCY);
      },
      onMessage(cb) { messageCbs.add(cb); return () => { messageCbs.delete(cb); }; },
      onClose(cb) { closeCbs.add(cb); return () => { closeCbs.delete(cb); }; },
      close: () => { if (s.ended) return; end(); setTimeout(() => this.rooms.leave(member), LATENCY); },   // a dead socket tells the server nothing
    };
    (s as NetSocket & { end(): void }).end = end;
    this.sockets.push(s);
    return s;
  }
  /** What `routes/signal.ts` does with a message. */
  private serverGot(s: NetSocket, raw: string): void {
    const msg = parseClientMsg(raw);
    const fail = (code: 'not-found' | 'full' | 'bad-request') => s.member.send({ t: 'error', code });
    if (!msg) { fail('bad-request'); return; }
    switch (msg.t) {
      case 'create': { const r = this.rooms.create(s.member); if ('error' in r) fail(r.error); else s.member.send({ t: 'room', code: r.code }); break; }
      case 'join': { const r = this.rooms.join(msg.code, s.member); if ('error' in r) fail(r.error); else s.member.send({ t: 'joined', code: msg.code, role: r.role }); break; }
      case 'signal': if (!this.rooms.relay(s.member, msg.data)) fail('bad-request'); break;
      case 'leave': this.rooms.leave(s.member); break;
    }
  }
  /** The signaling socket of `side` dies. The server hears of it at once, or (`zombie`) only when the returned call runs. */
  killSocket(side: Side, opts: { zombie?: boolean } = {}): () => void {
    const s = this.sockets.filter(x => x.side === side && !x.ended).at(-1)!;
    (s as NetSocket & { end(): void }).end();
    const release = () => this.rooms.leave(s.member);
    if (!opts.zombie) release();
    return release;
  }
  /** The network under the link goes: `side` notices its channel closed; the other side notices when it is cut too. */
  cut(side: Side): void {
    const p = this.pair!;
    p.host.severed = p.guest.severed = true;
    p[side].close();
  }
}

const RULES = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } };

async function match() {
  const net = new Net();
  vi.stubGlobal('RTCPeerConnection', netPeerConnection(net));
  const make = (side: Side, seed: number) => {
    const app: AppState = createAppState({ rng: seededRng(seed), ballStyleCount: 14 });
    const svc: OnlineService = createOnlineService({
      app, signalUrl: 'ws://x', iceServers: [], build: () => 'b', now: () => Date.now(), rng: seededRng(seed + 1), ballStyleCount: 14, openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {},
      net: { connectSignaling: () => net.connectSignaling(side), connectPeer },
    });
    return { app, svc, o: app.session.online, c: app.session.online.conn };
  };
  const host = make('host', 1), guest = make('guest', 11);
  /** Time passes; both judge their deadlines, as `tickOnline` does every tick. */
  const advance = async (ms: number, step = 50) => {
    for (let t = 0; t < ms; t += step) {
      await vi.advanceTimersByTimeAsync(step);
      checkDeadlines(host.app); checkDeadlines(guest.app);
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
    await advance(10_100);
    expect(phases()).toEqual(['ended', 'ended']);
    expect([host.o.endReason, guest.o.endReason]).toEqual(['disconnected', 'disconnected']);
    await advance(1000);   // the last attempts are over
    net.iceOpen = true;
  };
  return { net, host, guest, advance, phases, windowLapses };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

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
  it('and the server still holds it: `full`, then the same socket joins once the slot is free', async () => {
    const { net, advance, phases } = await match();
    const release = net.killSocket('host', { zombie: true });
    net.cut('guest'); net.cut('host');
    await advance(3000);
    expect(phases()).toEqual(['reconnecting', 'reconnecting']);
    release();
    await advance(1500);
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
  it('the server still holds it: `full` until the slot is free', async () => {
    const { net, advance, phases } = await match();
    const release = net.killSocket('guest', { zombie: true });
    net.cut('host'); net.cut('guest');
    await advance(3000);
    expect(phases()).toEqual(['reconnecting', 'reconnecting']);
    release();
    await advance(1500);
    expect(phases()).toEqual(['playing', 'playing']);
  });
});

describe('reconnect inside the window, both sockets die', () => {
  it('both come back at once, the host\'s old socket still held: one is let in, the other when the slot is free', async () => {
    const { net, advance, phases } = await match();
    const release = net.killSocket('host', { zombie: true });
    net.killSocket('guest');
    net.cut('host'); net.cut('guest');
    await advance(3000);
    release();
    await advance(1500);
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
  it('the room is gone: both end disconnected and the rematch says so', async () => {
    const { net, advance, phases, host, guest } = await match();
    net.killSocket('host'); net.killSocket('guest');
    net.cut('host'); net.cut('guest');
    await advance(10_100);
    expect(phases()).toEqual(['ended', 'ended']);
    expect(host.o.endReason).toBe('disconnected');
    host.svc.rematch(); guest.svc.rematch();
    await advance(1000);
    expect([host.c.error, guest.c.error]).toEqual(['room-gone', 'room-gone']);
    expect(host.c.rematch.mine).toBe(false);
  });
});

describe('rematch after the window lapsed', () => {
  it('a ready heard in the window, the host asks first, the guest 30 s later', async () => {
    const { host, guest, advance, phases, windowLapses } = await match();
    await windowLapses();
    host.svc.rematch();
    await advance(30_000, 500);
    expect(phases()).toEqual(['ended', 'ended']);
    guest.svc.rematch();
    await advance(1500);
    expect(phases()).toEqual(['playing', 'playing']);
    expect([host.c.rematch.mine, guest.c.rematch.mine]).toEqual([false, false]);
  });
  it('the guest asks first, the host 30 s later', async () => {
    const { host, guest, advance, phases, windowLapses } = await match();
    await windowLapses();
    guest.svc.rematch();
    await advance(30_000, 500);
    expect(phases()).toEqual(['ended', 'ended']);
    host.svc.rematch();
    await advance(1500);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('both ask at once', async () => {
    const { host, guest, advance, phases, windowLapses } = await match();
    await windowLapses();
    host.svc.rematch(); guest.svc.rematch();
    await advance(1500);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('the host asks first and its attempt runs out before the guest asks: the retry finds the guest', async () => {
    const { host, guest, advance, phases, windowLapses } = await match();
    await windowLapses();
    host.svc.rematch();
    await advance(HOST_WAIT_MS + 60_000, 5000);
    expect(host.c.rematch.mine).toBe(true);
    expect(host.c.error).toBeNull();
    guest.svc.rematch();
    await advance(1500);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('the guest asks first, the host socket has died in the meantime and joins later', async () => {
    const { net, host, guest, advance, phases, windowLapses } = await match();
    await windowLapses();
    guest.svc.rematch();
    await advance(1000);
    net.killSocket('host');
    await advance(1000);
    host.svc.rematch();
    await advance(1500);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('the host asks first, the guest socket died and joins when it asks', async () => {
    const { net, host, guest, advance, phases, windowLapses } = await match();
    await windowLapses();
    net.killSocket('guest');
    host.svc.rematch();
    await advance(5000);
    guest.svc.rematch();
    await advance(1500);
    expect(phases()).toEqual(['playing', 'playing']);
  });
  it('a join answered `full` is tried again and gets through once the server freed the slot', async () => {
    const { net, host, guest, advance, phases, windowLapses } = await match();
    await windowLapses();
    const release = net.killSocket('guest', { zombie: true });
    guest.svc.rematch(); host.svc.rematch();
    await advance(20_000, 200);
    expect(phases()).toEqual(['ended', 'ended']);
    expect([guest.c.rematch.mine, guest.c.error]).toEqual([true, null]);
    release();
    await advance(10_000, 200);
    expect(phases()).toEqual(['playing', 'playing']);
    expect(net.sockets.filter(s => s.side === 'guest')).toHaveLength(2);   // one new socket, not one per try
  });
});

describe('one side still in its window when the other asks for the rematch', () => {
  it.each([['host', 'guest'], ['guest', 'host']] as const)('%s asks: the %s stops waiting for frames and can rematch', async (asker, other) => {
    const t = await match();
    t.net.iceOpen = false;
    t.net.cut(asker);
    await t.advance(10_200);   // the asker's window is over, the other side has not noticed yet
    expect(t[asker].o.phase).toBe('ended');
    t.net.iceOpen = true;
    t.net.cut(other);
    await t.advance(1000);
    t[asker].svc.rematch();
    await t.advance(1500);
    expect(t[other].o.phase).toBe('ended');
    expect(t[other].o.endReason).toBe('disconnected');
    t[other].svc.rematch();
    await t.advance(1500);
    expect(t.phases()).toEqual(['playing', 'playing']);
  });
});
