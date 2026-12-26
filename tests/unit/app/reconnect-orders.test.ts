import { createFxState } from '../../../src/fx/state';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRooms, type Member } from '../../../packages/server/src/rooms';
import { createOnlineService, type OnlineService } from '../../../src/app/online-service';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { onlineMatch } from '../../../src/game/online-match';
import { createAppState, type AppState } from '../../../src/game/state';
import { parseClientMsg, parseServerMsg, type ServerMsg } from '../../../packages/shared/src/protocol/signal';
import type { Signaling } from '../../../src/net/signaling';
import { connectPeer } from '../../../src/net/webrtc';
import { seededRng } from '../../../src/sim/rng';

/**
 * Host and guest as two whole online services over the real `connectPeer`, the real rooms and the real wire format;
 * only the sockets and the PeerConnection are fakes. Every message takes `LATENCY` and stays in order per direction.
 * Each test pins one order of events of the reconnect.
 */
const LATENCY = 10;
/** Measured in Chromium: how long after the path died each side says `disconnected`. */
const DISCONNECTED_AFTER = { host: 5500, guest: 7450 } as const;
type Side = 'host' | 'guest';

class NetChannel extends EventTarget {
  readyState: 'connecting' | 'open' | 'closed' = 'connecting';
  peer: NetChannel | null = null;
  /** The network between the two is gone: nothing gets through, not even the close. */
  severed = false;
  /** A gap in the path: the reliable channel keeps the messages and sends them once the path is back. */
  held: string[] | null = null;
  heal(): void { const held = this.held ?? []; this.held = null; for (const data of held) this.send(data); }
  send(data: string): void {
    const to = this.peer;
    if (!to || this.severed) return;
    if (this.held) { this.held.push(data); return; }
    setTimeout(() => { if (!this.severed && to.readyState === 'open') to.dispatchEvent(Object.assign(new Event('message'), { data })); }, LATENCY);
  }
  close(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
    const to = this.peer;
    if (to && !this.severed && !this.held) setTimeout(() => to.close(), LATENCY);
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
    /** The DTLS fingerprint this connection shows: its side's page certificate, else a fresh one per connection. */
    readonly print: string;
    constructor(config?: { certificates?: Array<{ print?: string }> }) {
      super(); NetPC.byId.set(this.id, this);
      this.print = config?.certificates?.[0]?.print ?? `FF:${this.id.toString(16).toUpperCase()}`;
    }
    get remoteDescription(): { sdp: string } | null {
      const other: NetPC | undefined = this.remote === null ? undefined : NetPC.byId.get(this.remote);
      return other ? { sdp: `a=fingerprint:sha-256 ${other.print}` } : null;
    }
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
      net.ends = { host: this, guest: other };
      other.dispatchEvent(Object.assign(new Event('datachannel'), { channel: incoming }));
      this.dc.open(); incoming.open();
    }
    setIce(state: RTCIceConnectionState): void { if (this.closed) return; this.iceConnectionState = state; this.dispatchEvent(new Event('iceconnectionstatechange')); }
    async getStats() { return new Map(); }
    close(): void { this.closed = true; this.iceConnectionState = 'closed'; this.dc?.close(); }
  };
}

interface NetSocket extends Signaling { member: Member; side: Side; ended: boolean; /** Looks open, but nothing gets through. */ mute: boolean }

class Net {
  nextPc = 1;
  iceOpen = true;
  pair: Record<Side, NetChannel> | null = null;
  ends: Record<Side, { setIce(state: RTCIceConnectionState): void }> | null = null;
  rooms = createRooms({ now: () => Date.now(), idleMs: 5 * 60_000 });
  sockets: NetSocket[] = [];
  /** The `running` of every `match` message the host sent, in order. */
  matchSent: boolean[] = [];
  /** Sides whose device reaches no server: their sockets carry nothing and new ones do not open. */
  offline = new Set<Side>();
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
        setTimeout(() => { if (!s.ended && !s.mute) { const m = parseServerMsg(raw)!; for (const cb of [...messageCbs]) cb(m); } }, LATENCY);
      },
    };
    const s: NetSocket = {
      member, side, ended: false, mute: this.offline.has(side),
      send: msg => {
        const raw = JSON.stringify(msg);
        if (!s.mute) setTimeout(() => this.serverGot(s, raw), LATENCY);
      },
      onMessage(cb) { messageCbs.add(cb); return () => { messageCbs.delete(cb); }; },
      onClose(cb) { closeCbs.add(cb); return () => { closeCbs.delete(cb); }; },
      onOpen(cb) { if (!s.mute) cb(); return () => {}; },
      close: () => { if (s.ended) return; end(); setTimeout(() => this.rooms.leave(member, true), LATENCY); },   // a dead socket tells the server nothing
    };
    (s as NetSocket & { end(): void }).end = end;
    this.sockets.push(s);
    return s;
  }
  /** What `routes/signal.ts` does with a message. */
  private serverGot(s: NetSocket, raw: string): void {
    const msg = parseClientMsg(raw);
    const fail = (code: 'not-found' | 'full' | 'bad-request' | 'event-expired' | 'event-unavailable') => s.member.send({ t: 'error', code });
    if (!msg) { fail('bad-request'); return; }
    switch (msg.t) {
      case 'create': { const r = this.rooms.create(s.member); if ('error' in r) fail(r.error); else s.member.send({ t: 'room', code: r.code, seat: r.seat }); break; }
      case 'join': { const r = this.rooms.join(msg.code, s.member, msg.seat); if ('error' in r) fail(r.error); else s.member.send({ t: 'joined', code: msg.code, role: r.role, seat: r.seat }); break; }
      case 'turn': { const ice = this.rooms.turn(s.member, msg.turnUser); s.member.send({ t: 'turn', request: msg.request, ...(ice ? { ice } : {}) }); break; }
      case 'match': this.rooms.setMatch(s.member, msg.running); if (s.side === 'host') this.matchSent.push(msg.running); break;
      case 'signal': if (!this.rooms.relay(s.member, msg.data)) fail('bad-request'); break;
      case 'leave': this.rooms.leave(s.member); break;
      case 'event-info': s.member.send({ t: 'event-info', playlist: weeklyEventAt(Date.now()), serverTime: Date.now() }); break;
    }
  }
  /** The signaling socket of `side` dies. The server hears of it at once, or (`zombie`) only when the returned call runs. */
  killSocket(side: Side, opts: { zombie?: boolean } = {}): () => void {
    const s = this.sockets.filter(x => x.side === side && !x.ended).at(-1)!;
    (s as NetSocket & { end(): void }).end();
    const release = () => this.rooms.leave(s.member, true);
    if (!opts.zombie) release();
    return release;
  }
  /**
   * The path of the running link dies without a word: nothing arrives, and ICE says `disconnected` as late as Chromium does
   * (`tests/engines/network-gap.spec.ts`). The returned call brings the same path back.
   */
  losePath(): () => void {
    const p = this.pair!, ends = this.ends!;
    p.host.held = []; p.guest.held = [];
    const timers = (['host', 'guest'] as const).map(side => setTimeout(() => ends[side].setIce('disconnected'), DISCONNECTED_AFTER[side]));
    return () => {
      timers.forEach(clearTimeout);
      p.host.heal(); p.guest.heal();
      ends.host.setIce('connected'); ends.guest.setIce('connected');
    };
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
    const app: AppState = createAppState({ createFxState, rng: seededRng(seed) });
    const svc: OnlineService = createOnlineService({
      app, signalUrl: 'ws://x', iceServers: [], build: () => 'b', now: () => Date.now(), rng: seededRng(seed + 1), openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {},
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

  it('keeps the socket of a device that reaches no server: the other side hears no departure and nobody gets a result', async () => {
    const { net, advance, phases, host, guest } = await match();
    const seated = net.sockets.filter(s => s.side === 'guest').at(-1)!;
    net.offline.add('guest');
    seated.mute = true;
    net.cut('host'); net.cut('guest');
    await advance(59_000, 500);
    expect(net.rooms.has(seated.member)).toBe(true);
    await advance(1500);
    expect(phases()).toEqual(['ended', 'ended']);
    expect([host.o.endReason, guest.o.endReason]).toEqual(['disconnected', 'disconnected']);
    expect([host.o.departureEnd, guest.o.departureEnd]).toEqual([null, null]);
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
