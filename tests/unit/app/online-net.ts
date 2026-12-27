import { weeklyEventAt } from '@wobble/shared/protocol';
import { createRooms, type Member } from '../../../packages/server/src/rooms';
import { parseClientMsg, parseServerMsg, type ServerMsg } from '../../../packages/shared/src/protocol/signal';
import type { Signaling } from '../../../src/net/signaling';

/**
 * Host and guest as two whole online services over the real `connectPeer`, the real rooms and the real wire format;
 * only the sockets and the PeerConnection are fakes. Every message takes `LATENCY` and stays in order per direction.
 * Each test pins one order of events of the reconnect.
 */
export const LATENCY = 10;
export const RELAY = 'turn:relay.example:3478?transport=udp';
/** Measured in Chromium: how long after the path died each side says `disconnected`. */
const DISCONNECTED_AFTER = { host: 5500, guest: 7450 } as const;
export type Side = 'host' | 'guest';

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

export function netPeerConnection(net: Net) {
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
    readonly relay: boolean;
    constructor(readonly config?: { certificates?: Array<{ print?: string }>; iceServers?: Array<{ urls: string | string[] }> }) {
      super(); this.relay = config?.iceServers?.some(s => [s.urls].flat().includes(RELAY)) ?? false;
      NetPC.byId.set(this.id, this);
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
      if (this.closed || !other || other.closed || !this.dc) return;
      if (!net.iceOpen) { net.waiting.push(() => this.pairWith(other)); return; }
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

export class Net {
  nextPc = 1;
  iceOpen = true;
  /** Connections that found no path yet: ICE keeps trying, so they open when there is one (`openIce`). */
  waiting: Array<() => void> = [];
  openIce(): void { this.iceOpen = true; for (const go of this.waiting.splice(0)) go(); }
  pair: Record<Side, NetChannel> | null = null;
  ends: Record<Side, { config?: { iceServers?: Array<{ urls: string | string[] }> }; closed: boolean; relay: boolean; setIce(state: RTCIceConnectionState): void }> | null = null;
  rooms = createRooms({ now: () => Date.now(), idleMs: 5 * 60_000, turn: { urls: [RELAY], secret: 'a'.repeat(32) } });
  /** Every request for relay credentials, in order. */
  turnAsks: Array<{ side: Side; served: boolean }> = [];
  sockets: NetSocket[] = [];
  /** The `running` of every `match` message the host sent, in order. */
  matchSent: boolean[] = [];
  /** Sides whose device reaches no server: their sockets carry nothing and new ones do not open. */
  offline = new Set<Side>();
  /** How long a dead socket takes to report the close the page asked for: the browser waits for an answer from the server. */
  closeAfter = 0;
  /** How long a new socket of a side takes to open. */
  openAfter: Partial<Record<Side, number>> = {};
  /** What the server names first on every socket (#2935). */
  stun: string[] | null = null;
  connectSignaling(side: Side): Signaling {
    const messageCbs = new Set<(m: ServerMsg) => void>();
    const closeCbs = new Set<() => void>();
    const end = () => {
      if (s.ended) return;
      s.ended = true;
      for (const cb of [...closeCbs]) cb();
    };
    const opensAt = Date.now() + (this.openAfter[side] ?? 0);
    const member: Member & { address: string } = {
      address: side,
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
      onOpen(cb) {
        const wait = opensAt - Date.now(), go = () => { if (!s.ended) cb(); };
        if (!s.mute) { if (wait > 0) setTimeout(go, wait); else go(); }
        return () => {};
      },
      close: () => { if (s.ended) return; if (s.mute && this.closeAfter) { setTimeout(end, this.closeAfter); return; } end(); setTimeout(() => this.rooms.leave(member, true), LATENCY); },   // a dead socket tells the server nothing
    };
    (s as NetSocket & { end(): void }).end = end;
    this.sockets.push(s);
    if (this.stun) member.send({ t: 'stun', urls: this.stun });
    return s;
  }
  /** What `routes/signal.ts` does with a message. */
  private serverGot(s: NetSocket, raw: string): void {
    const msg = parseClientMsg(raw);
    const fail = (code: 'not-found' | 'full' | 'bad-request' | 'event-expired' | 'event-unavailable') => s.member.send({ t: 'error', code });
    if (!msg) { fail('bad-request'); return; }
    switch (msg.t) {
      case 'create': { const r = this.rooms.create(s.member); if ('error' in r) fail(r.error); else s.member.send({ t: 'room', code: r.code, seat: r.seat }); break; }
      case 'join': { const r = this.rooms.join(msg.code, s.member, msg.seat, msg.turnUser); if ('error' in r) fail(r.error); else s.member.send({ t: 'joined', code: msg.code, role: r.role, seat: r.seat, peer: r.peer, ...(r.ice ? { ice: r.ice } : {}) }); break; }
      case 'turn': { const ice = this.rooms.turn(s.member, msg.turnUser); this.turnAsks.push({ side: s.side, served: !!ice }); s.member.send({ t: 'turn', request: msg.request, ...(ice ? { ice } : {}) }); break; }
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
      if (!ends.host.closed && !ends.guest.closed) { ends.host.setIce('connected'); ends.guest.setIce('connected'); }   // a closed end answers no check
    };
  }
  /** The network under the link goes: `side` notices its channel closed; the other side notices when it is cut too. */
  cut(side: Side): void {
    const p = this.pair!;
    p.host.severed = p.guest.severed = true;
    p[side].close();
  }
}
