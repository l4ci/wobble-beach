import type { ClientMsg, ServerMsg } from '../../../packages/shared/src/protocol/signal';
import type { Signaling } from '../../../src/net/signaling';
import type { ConnectOptions } from '../../../src/net/webrtc';

type ConnectDefaults = 'signaling' | 'iceServers' | 'timeoutMs';
/** One role's `ConnectOptions` over a test's defaults: the role and its fields stay required, the defaults optional. */
export type ConnectOverrides<O = ConnectOptions> = O extends ConnectOptions ? Omit<O, ConnectDefaults> & Partial<Pick<O, ConnectDefaults>> : never;

export class FakeDataChannel extends EventTarget {
  readyState: 'connecting' | 'open' | 'closed' = 'connecting';
  readonly sent: string[] = [];
  constructor(readonly label: string, readonly options?: { ordered?: boolean; maxRetransmits?: number; maxPacketLifeTime?: number }) { super(); }
  send(data: string): void { this.sent.push(data); }
  close(): void { this.readyState = 'closed'; this.dispatchEvent(new Event('close')); }
  open(): void { this.readyState = 'open'; this.dispatchEvent(new Event('open')); }
  receive(data: string): void { this.dispatchEvent(Object.assign(new Event('message'), { data })); }
}

export class FakePeerConnection extends EventTarget {
  static all: FakePeerConnection[] = [];
  iceConnectionState: RTCIceConnectionState = 'new';
  closed = false;
  channel: FakeDataChannel | null = null;
  remote: { type: string; sdp: string } | null = null;
  get remoteDescription() { return this.remote; }
  added: unknown[] = [];
  stats: Array<Record<string, unknown>> = [];
  constructor(readonly config?: unknown) { super(); FakePeerConnection.all.push(this); }
  createDataChannel(label: string, options?: FakeDataChannel['options']): FakeDataChannel { return (this.channel = new FakeDataChannel(label, options)); }
  async createOffer() { return { type: 'offer', sdp: 'offer-sdp' }; }
  async createAnswer() { return { type: 'answer', sdp: 'answer-sdp' }; }
  async setLocalDescription() {}
  async setRemoteDescription(d: { type: string; sdp: string }) { this.remote = d; }
  async addIceCandidate(c: unknown) { this.added.push(c); }
  async getStats() { return new Map(this.stats.map((s, i) => [String(i), s])); }
  close(): void { this.closed = true; this.iceConnectionState = 'closed'; }
  /** The remote side opens its channel: the guest gets it through `datachannel`. */
  incoming(ch: FakeDataChannel): void { this.dispatchEvent(Object.assign(new Event('datachannel'), { channel: ch })); }
  setIce(state: RTCIceConnectionState): void { this.iceConnectionState = state; this.dispatchEvent(new Event('iceconnectionstatechange')); }
  candidate(c: unknown): void { this.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: c })); }
}

export interface FakeSignaling extends Signaling { sent: ClientMsg[]; closeCalled: boolean; emit(msg: ServerMsg): void; end(code?: number): void; open(): void }

/** A signalling socket that is open from the start. */
export function fakeSignaling(): FakeSignaling { return signalingFake(true); }
/** A signalling socket still connecting, as against a server that is down; `open()` opens it later. */
export function connectingSignaling(): FakeSignaling { return signalingFake(false); }

function signalingFake(opened: boolean): FakeSignaling {
  const messageCbs = new Set<(m: ServerMsg) => void>();
  const closeCbs = new Set<(code?: number) => void>();
  const openCbs = new Set<() => void>();
  const sig: FakeSignaling = {
    sent: [], closeCalled: false,
    send(msg) { sig.sent.push(msg); },
    onMessage(cb) { messageCbs.add(cb); return () => { messageCbs.delete(cb); }; },
    onOpen(cb) { if (opened) { cb(); return () => {}; } openCbs.add(cb); return () => { openCbs.delete(cb); }; },
    open() { opened = true; for (const cb of [...openCbs.values()]) { openCbs.delete(cb); cb(); } },
    onClose(cb) { closeCbs.add(cb); return () => { closeCbs.delete(cb); }; },
    close() { sig.closeCalled = true; sig.end(); },
    emit(msg) { for (const cb of [...messageCbs]) cb(msg); },
    end(code) { for (const cb of [...closeCbs]) cb(code); },
  };
  return sig;
}
