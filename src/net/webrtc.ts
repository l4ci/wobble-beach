import type { Channel } from './channel';
import type { NetMsg } from './protocol';
import type { Signaling } from './signaling';
import type { SignalPayload } from './signal-protocol';

export type ConnectErrorReason = 'timeout' | 'ice-failed' | 'not-found' | 'full' | 'signaling-closed';

export class ConnectError extends Error {
  constructor(readonly reason: ConnectErrorReason) { super(`connect failed: ${reason}`); this.name = 'ConnectError'; }
}

/** Type of the local candidate of the pair in use: `host` = same network, `srflx` = through STUN, `relay` = through TURN. */
export type PairType = 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';

export interface PeerLink {
  /** Over one reliable, ordered DataChannel. Messages that arrive before the first `onMessage` are kept for it. */
  channel: Channel;
  close(): void;
  /** Once, when the channel closes or ICE fails, also after `close()`. Returns the unsubscribe. */
  onClose(cb: () => void): () => void;
  pairType(): Promise<PairType>;
}

export interface ConnectOptions {
  role: 'host' | 'guest';
  /** Room to join; required for the guest. */
  code?: string;
  /** The host's room code as soon as the server made the room: show it to the guest. */
  onRoom?: (code: string) => void;
  signaling: Signaling;
  iceServers: readonly { urls: string }[];
  /** From the call, not from the first message. */
  timeoutMs: number;
  /** The caller owns `signaling`: it stays open after the channel is up (and after a failure), so the room lives on for a reconnect. */
  keepSignaling?: boolean;
  /**
   * Find the other side again in a room that already exists (`code` is required). Nobody leaves the room, so it
   * survives while one member is in it: with `reuse` the socket is still a member, otherwise it joins the code (the free
   * role). The guest listens and tells the host (`ready`); the host offers on that. `peerPresent`: a `ready` came in
   * before the host started waiting, so it offers at once.
   */
  rejoin?: { reuse: boolean; peerPresent?: boolean };
}

const CHANNEL_LABEL = 'wobble';

function parseNetMsg(raw: unknown): NetMsg | null {
  if (typeof raw !== 'string') return null;
  try {
    const v: unknown = JSON.parse(raw);
    return typeof v === 'object' && v !== null && typeof (v as { t?: unknown }).t === 'string' ? (v as NetMsg) : null;
  } catch { return null; }
}

async function pairTypeOf(pc: RTCPeerConnection): Promise<PairType> {
  const reports: Record<string, unknown>[] = [];
  (await pc.getStats()).forEach(r => { reports.push(r as Record<string, unknown>); });
  const byId = (id: unknown) => reports.find(r => r.id === id);
  const selected = byId(reports.find(r => r.type === 'transport')?.selectedCandidatePairId);
  const pair = selected ?? reports.find(r => r.type === 'candidate-pair' && r.state === 'succeeded' && r.nominated === true);
  const type = byId(pair?.localCandidateId)?.candidateType;
  return type === 'host' || type === 'srflx' || type === 'prflx' || type === 'relay' ? type : 'unknown';
}

function peerLink(pc: RTCPeerConnection, dc: RTCDataChannel): PeerLink {
  const listeners = new Set<(msg: NetMsg) => void>();
  const backlog: NetMsg[] = [];
  const closeCbs = new Set<() => void>();
  let closed = false;

  const ended = () => {
    if (closed) return;
    closed = true;
    for (const cb of [...closeCbs]) cb();
  };
  dc.addEventListener('message', e => {
    const msg = parseNetMsg(e.data);
    if (!msg) return;
    if (listeners.size === 0) backlog.push(msg);
    else for (const cb of [...listeners]) cb(msg);
  });
  dc.addEventListener('close', ended);
  pc.addEventListener('iceconnectionstatechange', () => {
    if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') ended();
  });

  return {
    channel: {
      send(msg) { if (dc.readyState === 'open') dc.send(JSON.stringify(msg)); },
      onMessage(cb) {
        listeners.add(cb);
        for (const msg of backlog.splice(0)) cb(msg);
        return () => { listeners.delete(cb); };
      },
    },
    close() { dc.close(); pc.close(); ended(); },
    onClose(cb) { closeCbs.add(cb); return () => { closeCbs.delete(cb); }; },
    pairType: () => pairTypeOf(pc),
  };
}

/**
 * Finds the other side through `signaling` and opens one DataChannel. Resolves when it is open, and then closes the
 * signaling; rejects with a `ConnectError` once `timeoutMs` have passed or earlier on a hard failure. The other side
 * closing the signaling first (it opens its channel before we do) does not count as a failure once both descriptions
 * have been exchanged: only the deadline or ICE failure ends the attempt then. Every failure closes the PeerConnection and the signaling.
 */
export function connectPeer({ role, code, onRoom, signaling, iceServers, timeoutMs, keepSignaling = false, rejoin }: ConnectOptions): Promise<PeerLink> {
  return new Promise<PeerLink>((resolve, reject) => {
    let pc: RTCPeerConnection | null = null;
    let remoteSet = false;
    /** Both descriptions are on their way: the other side has what it needs, so it finishing first is not abandonment. */
    let exchanged = false;
    let pending: unknown[] = [];
    let settled = false;
    const offs: Array<() => void> = [];

    const finish = () => { settled = true; clearTimeout(timer); for (const off of offs) off(); };
    const fail = (reason: ConnectErrorReason) => {
      if (settled) return;
      finish();
      pc?.close();
      if (!keepSignaling) signaling.close();
      reject(new ConnectError(reason));
    };
    const succeed = (dc: RTCDataChannel) => {
      if (settled) return;
      finish();
      const link = peerLink(pc!, dc);
      if (!keepSignaling) signaling.close();
      resolve(link);
    };
    const timer = setTimeout(() => fail('timeout'), timeoutMs);
    const send = (data: SignalPayload) => signaling.send({ t: 'signal', data });
    const guard = (work: Promise<void>) => { work.catch(() => fail('ice-failed')); };

    let offering = false;
    function drop(): void { pc?.close(); pc = null; remoteSet = false; exchanged = false; offering = false; pending = []; }
    function open(): RTCPeerConnection {
      drop();
      const next = new RTCPeerConnection({ iceServers: iceServers.map(s => ({ ...s })) });
      pc = next;
      next.addEventListener('icecandidate', e => {
        if (e.candidate) send({ kind: 'ice', candidate: e.candidate.toJSON() });
      });
      next.addEventListener('iceconnectionstatechange', () => { if (next.iceConnectionState === 'failed') fail('ice-failed'); });
      return next;
    }
    async function setRemote(type: 'offer' | 'answer', sdp: string): Promise<void> {
      await pc!.setRemoteDescription({ type, sdp });
      remoteSet = true;
      for (const c of pending.splice(0)) await pc!.addIceCandidate(c as RTCIceCandidateInit);
    }

    let readyLost = false;
    function listen(): void {
      const next = open();
      next.addEventListener('datachannel', e => {
        const dc = e.channel;
        if (dc.readyState === 'open') succeed(dc); else dc.addEventListener('open', () => succeed(dc));
      });
    }
    async function offer(): Promise<void> {
      const next = open();
      offering = true;
      const dc = next.createDataChannel(CHANNEL_LABEL, { ordered: true });
      dc.addEventListener('open', () => succeed(dc));
      const desc = await next.createOffer();
      await next.setLocalDescription(desc);
      send({ kind: 'offer', sdp: desc.sdp ?? '' });
    }
    async function answer(sdp: string): Promise<void> {
      const next = pc!;
      await setRemote('offer', sdp);
      const desc = await next.createAnswer();
      await next.setLocalDescription(desc);
      exchanged = true;
      send({ kind: 'answer', sdp: desc.sdp ?? '' });
    }

    offs.push(signaling.onClose(() => { if (!exchanged) fail('signaling-closed'); }));
    offs.push(signaling.onMessage(msg => {
      if (settled) return;
      switch (msg.t) {
        case 'room': onRoom?.(msg.code); break;
        case 'joined': {
          if (role === 'host') break;   // a rejoining host: the guest says `ready`
          if (msg.role !== 'guest') { fail('not-found'); break; }   // the host left: nobody to offer
          listen();
          if (rejoin) send({ kind: 'ready' });
          break;
        }
        case 'peer-joined':
          if (rejoin) { if (role === 'guest' && readyLost) { readyLost = false; send({ kind: 'ready' }); } }   // the host is back in the room
          else if (role === 'host') guard(offer());
          break;
        case 'peer-left':
          if (exchanged) break;   // it opened its channel and closed the signaling first; ours is on its way
          if (role === 'guest') { if (!rejoin) fail('not-found'); } else if (!rejoin) drop();
          break;
        case 'signal': {
          const { data } = msg;
          if (data.kind === 'ready') { if (role === 'host' && rejoin && !offering) guard(offer()); break; }
          if (!pc) break;
          if (data.kind === 'offer' && role === 'guest') guard(answer(data.sdp));
          else if (data.kind === 'answer' && role === 'host') { exchanged = true; guard(setRemote('answer', data.sdp)); }
          else if (data.kind === 'ice') {
            if (remoteSet) guard(pc.addIceCandidate(data.candidate as RTCIceCandidateInit));
            else pending.push(data.candidate);
          }
          break;
        }
        case 'error':
          if (exchanged) break;   // a relay to a peer that already left
          if (rejoin && msg.code === 'bad-request') { readyLost = true; break; }   // our `ready` met an empty room side: its owner is on its way back
          fail(msg.code === 'not-found' || msg.code === 'full' ? msg.code : 'signaling-closed');
          break;
      }
    }));

    if (rejoin) {
      if (code === undefined) fail('not-found');
      else if (role === 'guest') {
        if (rejoin.reuse) { listen(); send({ kind: 'ready' }); } else signaling.send({ t: 'join', code });
      } else {
        if (!rejoin.reuse) signaling.send({ t: 'join', code });
        if (rejoin.peerPresent) guard(offer());
      }
    } else if (role === 'host') signaling.send({ t: 'create' });
    else if (code === undefined) fail('not-found');
    else signaling.send({ t: 'join', code });
  });
}
