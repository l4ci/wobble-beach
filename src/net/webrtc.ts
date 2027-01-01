import type { MatchTicket } from '@wobble/shared/protocol';
import type { IceServer, LinkPath } from '../config/net';
import type { TurnRefusal } from '../config/online-view';
import type { Channel } from './channel';
import { parseNetMsg, type NetMsg } from './protocol';
import { canonicalEventDescriptor, ConnectError, EventConnectError, type ConnectErrorReason } from './connect-error';
import type { Signaling } from './signaling';
import { eventAdmits, sameEventPlaylist, type EventPlaylist, type WeeklyEventDescriptor, type ServerMsg, type SignalLang, type SignalPayload } from '@wobble/shared/protocol';
import { candidateTypeOf, logConnectFailure, newDiagnostics } from './connect-diagnostics';

export { canonicalEventDescriptor, ConnectError, EventConnectError, type ConnectErrorReason } from './connect-error';

/**
 * Kind of the path in use: `host` = same network, `srflx` = through STUN, `relay` = through TURN. It is the type of the local
 * candidate of the pair, except that a peer-reflexive local candidate against a host remote is `host` (see `pairTypeOf`).
 */
export type PairType = 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';

/** On top of the wait the server names for an absent host (#3210). */
const HOST_WAIT_SLACK_MS = 5_000;

export interface PeerLink {
  /** Over one reliable, ordered DataChannel. Keeps at most 256 messages while no `onMessage` listener is attached, and gives them to every listener that attaches in the same turn. */
  channel: Channel;
  close(): void;
  /** Once, when the channel closes, ICE fails or stays `disconnected` past the grace, also after `close()`. Returns the unsubscribe. */
  onClose(cb: () => void): () => void;
  /**
   * `true` once ICE has said `disconnected` for `ICE_WEAK_MS`, `false` when it recovers after that. The path may still come
   * back, so the link stays open and in use: the caller only prepares another one beside it. Returns the unsubscribe.
   */
  onWeak(cb: (weak: boolean) => void): () => void;
  /** How long ago the last message of the other side arrived; from the opening while there was none. */
  silentMs(): number;
  /** Resolves with the first message of the other side: the link carries data and the other side has it open too. */
  heard: Promise<void>;
  pairType(): Promise<PairType>;
  /** The path in use now, in the words of the performance overlay; it can change while the link stands (#2967). */
  path(): Promise<LinkPath>;
  /**
   * The DTLS fingerprint(s) of the other side, from its description; DTLS made sure it holds the key. With one
   * `certificate` per page session it stays the same across reconnects, so a stranger in the freed seat shows another one.
   * Null when the description names none.
   */
  remoteFingerprint: string | null;
}

/** What every role shares. The role-specific fields live on the variants of `ConnectOptions`. */
export interface ConnectCommon {
  playlist?: EventPlaylist;
  /** Validated before SDP negotiation. Null denotes an ordinary room. */
  onPlaylist?(playlist: WeeklyEventDescriptor | null, serverTime?: number): void;
  signaling: Signaling;
  /** Known before the server names its own (`stun`), which then replaces them. */
  iceServers: readonly IceServer[];
  iceServerSource?: 'signal' | 'fallback';
  /** Page-session cache: survives retries and new sockets; the server still authorizes every new seat. */
  turn?: { ice?: readonly IceServer[] };
  /** Stale callbacks must not change the shared cache or open a replacement connection. */
  isCurrent?: () => boolean;
  /** Explicit STUN-only diagnostic mode. */
  allowTurn?: boolean;
  /** No relay for this attempt; direct STUN negotiation continues. */
  onTurnUnavailable?(reason: TurnRefusal): void;
  /** From the call, not from the first message. */
  timeoutMs: number;
  /**
   * Called once when the negotiation with the other side begins: the host when the guest has arrived (not when the room was
   * made), a guest when the host's room answered, a quick or ranked seeker when the server paired it. Never for a rejoin.
   * For a clock mark and the state on the screen: it must not throw or wait.
   */
  onNegotiating?(): void;
  /** The host: the guest it was negotiating with left before the link opened, and the room waits again. */
  onPeerGone?(): void;
  /** The guest of a room whose host is away (#3210): true while it waits for them. */
  onHostAway?(away: boolean): void;
  /** The caller owns `signaling`: it stays open after the channel is up (and after a failure), so the room lives on for a reconnect. */
  keepSignaling?: boolean;
  /** Ends the attempt without a failure report: a link prepared beside a path that came back is not needed any more. */
  abort?: AbortSignal;
  /** This page's certificate (`pageCertificate`): every connection of the session shows the same fingerprint. */
  certificate?: RTCCertificate;
}

/**
 * Find the other side again in a room that already exists. Nobody leaves the room, so it survives while one member is in
 * it: `reuse` says the socket is a member of the room, otherwise it joins the code. The guest opens a new listener and
 * names it (`ready`) at the start and whenever the host comes back on a new socket; the host offers to the listener it
 * heard last, over any offer before. `peerReady`: the listener of a `ready` heard before the host started waiting, so it
 * offers at once. It may be stale: that offer goes unanswered, the next `ready` replaces it.
 */
export interface RejoinOptions {
  reuse: boolean;
  peerReady?: number;
  /** The seat token the server gave this client: the server holds a lost seat for it and refuses others. */
  seat?: string;
}

/** Quick match and Ranked: the build id the server pairs by, who we turned out to be, and the deadline from the pairing. */
export interface QuickOptions {
  build: string;
  onSeat: (role: 'host' | 'guest', code: string) => void;
  pairedTimeoutMs: number;
  /** Search among playtest players only (#2982). */
  playtest?: true;
}

/**
 * Ranked (#1330): the socket sends `ranked` with this single-use `pass` instead of `quick` (and no playlist). The server
 * sends the ticket of the pairing after `room`/`joined`, possibly after the channel is up: `onTicket` hears it for as long
 * as the socket lives. `ranked-pass` / `ranked-failed` fail the connect.
 */
export interface RankedOptions extends QuickOptions {
  pass: string;
  onTicket(ticket: MatchTicket): void;
  /** While this search waits: whether somebody waits in the other ranked mode now (#2926). Never called by a server with one mode. */
  onOtherMode?(waiting: boolean): void;
}

/** A field the variant does not take. `?: undefined` keeps an explicit `undefined` (a caller's ternary) legal. */
type Without<K extends string> = { [P in K]?: undefined };

/**
 * One shape per role, so a missing field fails at compile time:
 * - `host` makes a room and hears its code (`onRoom`); `card` is the name and UI language the server keeps on the room
 *   for its link preview.
 * - `guest` joins the room `code`.
 * - `quick`: the server decides which seat we get (`room` = host, `joined` = guest) once it paired us by build id. The
 *   deadline starts at the pairing, not at the call: waiting for someone has no end here.
 * - `ranked`: a `quick` pairing in the server's ranked queue, on a pass and without a playlist (#1437: never both at once).
 * - A reservation (`reserved` set) claims a private role in an existing room through `join`; either side may arrive first.
 * - A rejoin (`rejoin` set) is a host or guest finding the other side again in the room `code`.
 */
export type ConnectOptions = ConnectCommon & (
  | { role: 'host' | 'guest'; code: string; reserved: { seat: string } } & Without<'quick' | 'ranked' | 'rejoin' | 'card' | 'onRoom' | 'playlist'>
  | { role: 'host'; card?: { name: string; lang: SignalLang; playtest?: true }; onRoom?: (code: string) => void } & Without<'code' | 'quick' | 'ranked' | 'rejoin' | 'reserved'>
  | { role: 'guest'; code: string } & Without<'quick' | 'ranked' | 'rejoin' | 'card' | 'onRoom' | 'reserved'>
  | { role: 'quick'; quick: QuickOptions } & Without<'code' | 'ranked' | 'rejoin' | 'card' | 'onRoom' | 'reserved'>
  | { role: 'ranked'; ranked: RankedOptions } & Without<'code' | 'quick' | 'rejoin' | 'card' | 'onRoom' | 'playlist' | 'reserved'>
  | { role: 'host' | 'guest'; code: string; rejoin: RejoinOptions } & Without<'quick' | 'ranked' | 'card' | 'onRoom' | 'reserved'>
);

const CHANNEL_LABEL = 'wobble';
const TURN_REFRESH_BEFORE_MS = 150_000;
const TURN_REFRESH_WAIT_MS = 2000;
const MAX_BUFFERED_SIGNALS = 256;
/** Preserve the handshake prefix during listener gaps; drop later arrivals once full. */
const MAX_PEER_BACKLOG = 256;
/** UTF-16 code units, checked before JSON.parse; ample room for the handshake and all control messages. */
const MAX_PEER_MESSAGE_CHARS = 16_384;
/** Clear order of pause messages: what one link takes per second, and at once after a quiet time. A client sends a few per tick; the rest is room for a page that stood still. */
export const PEER_RATE = 4000;
export const PEER_BURST = 20_000;

/** How long a link may sit in ICE `disconnected` before it counts as lost and the reconnect flow starts. */
export const ICE_DISCONNECTED_GRACE_MS = 4000;
/** How long ICE `disconnected` lasts before another link is prepared while the old one may still come back (#2931). */
export const ICE_WEAK_MS = 1000;

/** Names the listeners of this page: a `ready` of a later attempt never reads as one from an earlier one. */
let nextListener = 1;
/** Correlates refreshes even when a timed-out attempt and its successor share a socket. */
let nextTurnRequest = 1;

/** Every `a=fingerprint` line of a description, normalised and sorted; null when there is none. */
export function fingerprintOf(sdp: string | undefined): string | null {
  const prints = [...(sdp ?? '').matchAll(/^a=fingerprint:(\S+) ([0-9A-Fa-f:]+)\s*$/gm)].map(m => `${m[1]!.toLowerCase()} ${m[2]!.toUpperCase()}`);
  return prints.length ? [...new Set(prints)].sort().join(',') : null;
}

function decodeNetMsg(raw: unknown): NetMsg | null {
  if (typeof raw !== 'string' || raw.length > MAX_PEER_MESSAGE_CHARS) return null;
  try { return parseNetMsg(JSON.parse(raw)); } catch { return null; }
}

const CANDIDATE_TYPES = ['host', 'srflx', 'prflx', 'relay'] as const;
const candidateType = (v: unknown): PairType => CANDIDATE_TYPES.find(t => t === v) ?? 'unknown';

/**
 * ICE may nominate a peer-reflexive local candidate (learned from the peer's check) even between two hosts on one network,
 * especially under load. The remote side then still names a host address, so that pair is the LAN. A prflx pair whose remote
 * is not host (hole punching through NATs) and any pair with a relay end are not.
 * Known limit: a heuristic. A local prflx against a remote host can also run over the internet when the other side has a
 * public address (public IPv4, global IPv6), and the display then wrongly says "Direkt im LAN". The same holds for host
 * against host. It affects only the display.
 */
function classifyPair(local: PairType, remote: PairType): PairType {
  if (local === 'relay' || remote === 'relay') return 'relay';
  if (local === 'prflx' && remote === 'host') return 'host';
  return local;
}

/** Both ends of the pair in use, as the browser reports them. */
async function pairOf(pc: RTCPeerConnection) {
  const reports: Record<string, unknown>[] = [];
  (await pc.getStats()).forEach(r => { reports.push(r as Record<string, unknown>); });
  const byId = (id: unknown) => reports.find(r => r.id === id);
  const selected = byId(reports.find(r => r.type === 'transport')?.selectedCandidatePairId);
  const pair = selected ?? reports.find(r => r.type === 'candidate-pair' && r.state === 'succeeded' && r.nominated === true);
  const near = byId(pair?.localCandidateId), far = byId(pair?.remoteCandidateId);
  return { near, far, local: candidateType(near?.candidateType), remote: candidateType(far?.candidateType) };
}

async function pairTypeOf(pc: RTCPeerConnection): Promise<PairType> {
  const { local, remote } = await pairOf(pc);
  return local === 'unknown' ? local : classifyPair(local, remote);
}

/** An address of a home or office network, or of one cable: RFC 1918, link-local, loopback, IPv6 unique local. A hidden `.local` name is none. */
function privateAddress(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  if (v.includes(':')) return /^(f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:|::1$)/i.test(v);
  return /^\d+\.\d+\.\d+\.\d+$/.test(v) && /^(10|127|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\./.test(v);
}

/**
 * Stricter than `classifyPair`: a host candidate can have a public address (IPv6), so a remote found through STUN is the internet,
 * and "same network" needs a private address at both ends. Browsers often hide them; the pair then is only `direct`.
 * The addresses serve this one decision: only the type and the protocol leave this function.
 */
async function pathOf(pc: RTCPeerConnection): Promise<LinkPath> {
  const { near, far, local, remote } = await pairOf(pc);
  const type = local === 'unknown' ? local : classifyPair(local, remote);
  const by = near?.relayProtocol ?? near?.protocol;   // through a relay: how this device talks to it
  return {
    kind: type === 'unknown' || type === 'relay' ? type : type !== 'host' || remote === 'srflx' ? 'net'
      : privateAddress(near?.address) && privateAddress(far?.address) ? 'lan' : 'direct',
    transport: by === 'udp' ? by : by === 'tcp' || by === 'tls' ? 'tcp' : null,
  };
}

function peerLink(pc: RTCPeerConnection, dc: RTCDataChannel): PeerLink {
  const listeners = new Set<(msg: NetMsg) => void>();
  const backlog: NetMsg[] = [];
  const closeCbs = new Set<() => void>();
  const weakCbs = new Set<(weak: boolean) => void>();
  let closed = false, weak = false, draining = false, heardAt = Date.now(), room = PEER_BURST, first = (): void => {};
  const heard = new Promise<void>(resolve => { first = resolve; });

  const setWeak = (next: boolean) => {
    if (closed || weak === next) return;
    weak = next;
    for (const cb of [...weakCbs]) cb(next);
  };
  const ended = () => {
    if (closed) return;
    closed = true;
    clearTimeout(weakTimer); clearTimeout(lostTimer);
    // Given up for good, so the other side must not find its way back to it: it would drop the try for a new link that this side waits on.
    dc.close(); pc.close();
    for (const cb of [...closeCbs]) cb();
  };
  const drain = () => {
    draining = false;
    if (listeners.size) for (const msg of backlog.splice(0)) for (const cb of [...listeners]) cb(msg);
  };
  dc.addEventListener('message', e => {
    if (closed) return;
    const at = Date.now();
    room = Math.min(PEER_BURST, room + Math.max(0, at - heardAt) * PEER_RATE / 1000) - 1;
    heardAt = at;
    if (room < 0) { ended(); return; }
    const msg = decodeNetMsg(e.data);
    if (!msg) return;
    first();
    if (listeners.size === 0 || draining) { if (backlog.length < MAX_PEER_BACKLOG) backlog.push(msg); }
    else for (const cb of [...listeners]) cb(msg);
  });
  dc.addEventListener('close', ended);
  let weakTimer: ReturnType<typeof setTimeout> | undefined;
  /** ICE `disconnected` is often a real drop; the browser may take ~30 s to say `failed`. A short blip recovers inside the grace. */
  let lostTimer: ReturnType<typeof setTimeout> | undefined;
  pc.addEventListener('iceconnectionstatechange', () => {
    const state = pc.iceConnectionState;
    if (state === 'failed' || state === 'closed') ended();
    else if (state === 'disconnected') {
      weakTimer ??= setTimeout(() => setWeak(true), ICE_WEAK_MS);
      lostTimer ??= setTimeout(ended, ICE_DISCONNECTED_GRACE_MS);
    } else {
      clearTimeout(weakTimer); clearTimeout(lostTimer);
      weakTimer = lostTimer = undefined;
      setWeak(false);
    }
  });

  return {
    channel: {
      send(msg) { if (dc.readyState === 'open') dc.send(JSON.stringify(msg)); },
      onMessage(cb) {
        listeners.add(cb);
        // Later in this turn: the hello inbox, the runner and the match attach one after the other, and each needs what waits here.
        if (backlog.length && !draining) { draining = true; queueMicrotask(drain); }
        return () => { listeners.delete(cb); };
      },
    },
    close: ended,
    onClose(cb) { closeCbs.add(cb); return () => { closeCbs.delete(cb); }; },
    onWeak(cb) { weakCbs.add(cb); return () => { weakCbs.delete(cb); }; },
    silentMs: () => Date.now() - heardAt,
    heard,
    pairType: () => pairTypeOf(pc),
    path: () => pathOf(pc),
    remoteFingerprint: fingerprintOf(pc.remoteDescription?.sdp),
  };
}

/**
 * Finds the other side through `signaling` and opens one DataChannel. Resolves when it is open, and then closes the
 * signaling; rejects with a `ConnectError` once `timeoutMs` have passed or earlier on a hard failure. The other side
 * closing the signaling first (it opens its channel before we do) does not count as a failure once both descriptions
 * have been exchanged: only the deadline or ICE failure ends the attempt then. Every failure closes the PeerConnection and the signaling.
 */
export function connectPeer(options: ConnectOptions): Promise<PeerLink> {
  const { role: wanted, onRoom, signaling, iceServers, timeoutMs, keepSignaling = false, rejoin, iceServerSource = 'fallback', certificate, turn, isCurrent = () => true, allowTurn = true, playlist, onPlaylist, onTurnUnavailable, onNegotiating, onPeerGone, onHostAway, abort } = options;
  /** Quick match and Ranked: the server pairs us and picks the seat. */
  const search = options.role === 'quick' ? options.quick : options.role === 'ranked' ? options.ranked : undefined;
  return new Promise<PeerLink>((resolve, reject) => {
    /** Settled by the server in a quick match; until then a quick seeker counts as host (nobody offers before `peer-joined`). */
    let role: 'host' | 'guest' = wanted === 'guest' ? 'guest' : 'host';
    let pc: RTCPeerConnection | null = null;
    let remoteSet = false;
    /** Both descriptions are on their way: the other side has what it needs, so it finishing first is not abandonment. */
    let exchanged = false;
    let pending: unknown[] = [];
    let settled = false;
    let negotiatedPlaylist: WeeklyEventDescriptor | null = null;
    const offs: Array<() => void> = [];
    const startedAt = Date.now();
    let base = allowTurn ? iceServers : iceServers.filter(s => !(Array.isArray(s.urls) ? s.urls : [s.urls]).some(u => /^turns?:/i.test(u)));
    let activeIce = base;
    const diag = newDiagnostics(base, iceServerSource);
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshing = false;
    let refreshRequest: number | undefined;
    let pairingTurnRequested = false;
    let turnUnavailableNotified = false;
    let refreshPair: Extract<ServerMsg, { t: 'joined' | 'peer-joined' }> | undefined;
    const signalBuffer: ServerMsg[] = [];
    const cached = allowTurn ? turn?.ice : undefined;
    const turnUser = cached?.find(s => s.username)?.username;
    const reuseHint = turnUser ? { turnUser } : {};
    function notifyTurnUnavailable(reason: TurnRefusal): void {
      if (turnUnavailableNotified) return;
      turnUnavailableNotified = true;
      onTurnUnavailable?.(reason);
    }
    function useIce(ice: readonly IceServer[] | undefined): void {
      if (!isCurrent() || !allowTurn) return;
      activeIce = ice ? [...base, ...ice] : base;
      if (turn) turn.ice = ice;
      diag.servers = newDiagnostics(activeIce, ice ? 'signal' : iceServerSource).servers;
    }

    const finish = () => { settled = true; if (timer !== undefined) clearTimeout(timer); clearTimeout(refreshTimer); signalBuffer.length = 0; for (const off of offs) off(); };
    const fail = (reason: ConnectErrorReason) => {
      if (settled) return;
      finish();
      drop();
      if (!keepSignaling) signaling.close();
      logConnectFailure({ ...diag, reason, role: wanted, elapsedMs: Date.now() - startedAt });
      reject(new ConnectError(reason, diag));
    };
    const cancel = () => {
      if (settled) return;
      finish(); drop();
      if (!keepSignaling) signaling.close();
      reject(new ConnectError('signaling-closed'));
    };
    const failEvent = (reason: 'event-expired' | 'event-unavailable') => {
      if (settled) return;
      finish(); drop();
      if (!keepSignaling) signaling.close();
      reject(new EventConnectError(reason));
    };
    function metadata(msg: { playlist?: WeeklyEventDescriptor; serverTime?: number }, paired = false): boolean {
      if (msg.playlist === undefined) {
        if (playlist || negotiatedPlaylist) { failEvent('event-unavailable'); return false; }
        onPlaylist?.(null); return isCurrent();
      }
      const event = canonicalEventDescriptor(msg.playlist);
      if ((!playlist && wanted !== 'guest') || !event || !Number.isFinite(msg.serverTime) || (playlist && !sameEventPlaylist(playlist, event))
        || (negotiatedPlaylist && !sameEventPlaylist(negotiatedPlaylist, event))) {
        failEvent('event-unavailable'); return false;
      }
      if (!rejoin && !eventAdmits(event, paired ? 'paired' : 'searching', msg.serverTime!)) {
        failEvent('event-expired'); return false;
      }
      negotiatedPlaylist = event;
      onPlaylist?.(event, msg.serverTime); return isCurrent();
    }
    const succeed = (dc: RTCDataChannel) => {
      if (settled) return;
      if (!isCurrent()) { fail('signaling-closed'); return; }
      finish();
      const link = peerLink(pc!, dc);
      if (!keepSignaling) signaling.close();
      resolve(link);
    };
    let timer: ReturnType<typeof setTimeout> | undefined = search ? undefined : setTimeout(() => fail('timeout'), timeoutMs);
    /** Quick match: the 15 s clock starts when the server pairs us. */
    const startClock = () => { if (search && timer === undefined && !settled) timer = setTimeout(() => fail('timeout'), search.pairedTimeoutMs); };
    let negotiating = false;
    const markNegotiating = () => { if (negotiating || rejoin) return; negotiating = true; try { onNegotiating?.(); } catch { /* what the caller marks or shows never changes the connect */ } };
    let hostAway = false;
    const hostWait = (ms: number | null): void => {
      if (ms === null && !hostAway) return;
      hostAway = ms !== null;
      clearTimeout(timer);
      // A little longer than the server's own end of the wait, so its `peer-left` answers first.
      timer = setTimeout(() => fail('timeout'), ms === null ? timeoutMs : ms + HOST_WAIT_SLACK_MS);
      onHostAway?.(hostAway);
    };
    const send = (data: SignalPayload) => signaling.send({ t: 'signal', data });
    /** Work on a connection that was replaced in the meantime has nothing left to say. */
    const guard = (work: Promise<void>) => { const at = pc; work.catch(() => { if (pc === at) fail('ice-failed'); }); };

    function drop(): void { pc?.close(); pc = null; remoteSet = false; exchanged = false; pending = []; }
    function open(): RTCPeerConnection {
      drop();
      const next = new RTCPeerConnection({ iceServers: activeIce.map(s => ({ ...s })), ...(certificate ? { certificates: [certificate] } : {}) });
      pc = next;
      next.addEventListener('icecandidate', e => {
        if (!e.candidate || next !== pc || !isCurrent()) return;
        const json = e.candidate.toJSON();
        diag.local.push(candidateTypeOf(json.candidate));
        send({ kind: 'ice', candidate: json });
      });
      next.addEventListener('icecandidateerror', event => {
        if (settled || next !== pc || !isCurrent() || !allowTurn || event.errorCode !== 486) return;
        // coturn may retain allocations beyond REST credential expiry. Browsers that
        // expose the TURN quota error can report it immediately. 486 does not say which quota; the
        // server refuses a full relay itself, so this is nearly always the two allocations per address.
        useIce(undefined);
        notifyTurnUnavailable('address');
      });
      next.addEventListener('iceconnectionstatechange', () => {
        if (settled || next !== pc || !isCurrent()) return;
        diag.ice.push({ state: next.iceConnectionState, atMs: Date.now() - startedAt });
        if (next.iceConnectionState === 'failed') fail('ice-failed');
      });
      next.addEventListener('icegatheringstatechange', () => {
        if (next === pc) diag.gathering.push({ state: next.iceGatheringState, atMs: Date.now() - startedAt });
      });
      return next;
    }
    /** In a rejoin a candidate may belong to a connection the other side has replaced: the browser refuses it, nothing lost. */
    function addCandidate(target: RTCPeerConnection, c: unknown): Promise<void> {
      const added = target.addIceCandidate(c as RTCIceCandidateInit);
      return rejoin ? added.catch(() => {}) : added;
    }
    async function setRemote(type: 'offer' | 'answer', sdp: string): Promise<void> {
      const next = pc!;
      await next.setRemoteDescription({ type, sdp });
      if (settled || next !== pc || !isCurrent()) return;
      remoteSet = true;
      for (const c of pending.splice(0)) await addCandidate(next, c);
    }

    /** The listener this rejoining guest told the host about last. */
    let listener: number | null = null;
    /** A new listener, and the host hears of it. */
    function sayReady(): void {
      listen();
      listener = nextListener++;
      send({ kind: 'ready', listener });
    }
    function listen(): void {
      const next = open();
      next.addEventListener('datachannel', e => {
        const dc = e.channel;
        if (dc.readyState === 'open') succeed(dc); else dc.addEventListener('open', () => succeed(dc));
      });
    }
    async function offer(to?: number): Promise<void> {
      const next = open();
      const dc = next.createDataChannel(CHANNEL_LABEL, { ordered: true });
      dc.addEventListener('open', () => succeed(dc));
      const desc = await next.createOffer();
      await next.setLocalDescription(desc);
      if (settled || next !== pc || !isCurrent()) return;
      send(to === undefined ? { kind: 'offer', sdp: desc.sdp ?? '' } : { kind: 'offer', sdp: desc.sdp ?? '', listener: to });
    }
    async function answer(sdp: string): Promise<void> {
      if (remoteSet) listen();   // the host started over: its earlier offer is dead, and so is what we answered to it
      const next = pc!;
      await setRemote('offer', sdp);
      if (settled || next !== pc || !isCurrent()) return;
      const desc = await next.createAnswer();
      await next.setLocalDescription(desc);
      if (settled || next !== pc || !isCurrent()) return;
      exchanged = true;
      send({ kind: 'answer', sdp: desc.sdp ?? '' });
    }

    offs.push(signaling.onClose(() => { if (!exchanged) fail('signaling-closed'); }));
    function onMessage(msg: ServerMsg): void {
      if (settled) return;
      if (!isCurrent()) { fail('signaling-closed'); return; }
      if (refreshing && (msg.t === 'signal' || msg.t === 'joined' || msg.t === 'peer-joined')) {
        // The wait is at most two seconds; bound even a misbehaving peer's backlog.
        if (signalBuffer.length >= MAX_BUFFERED_SIGNALS) { fail('signaling-closed'); return; }
        signalBuffer.push(msg);
        return;
      }
      // With the other seat empty the server refuses a `signal`: the request waits for `peer-joined` (also for a host who is away, #3210).
      if ((msg.t === 'joined' || msg.t === 'peer-joined') && (msg.t !== 'joined' || msg.peer !== false || (!options.reserved && !msg.wait)) && !msg.ice && allowTurn && turn && !pairingTurnRequested) {
        if (!metadata(msg, true)) return;
        pairingTurnRequested = true;
        refreshPair = msg;
        markNegotiating();
        startClock();
        // The server issues TURN only after it relays a signal. A fresh pairing has sent none yet, so send an inert
        // `ready` (listener 0: nobody listens yet) before the one request. The same after a rejoin: the new socket starts over.
        askPeer();
        requestTurn();
        return;
      }
      switch (msg.t) {
        case 'room':
          if (!metadata(msg)) break;
          if (search) { role = 'host'; search.onSeat('host', msg.code); } else onRoom?.(msg.code);
          break;
        case 'joined': {
          if (!metadata(msg, true)) break;
          useIce(msg.ice);
          if (search) {
            role = 'guest'; search.onSeat('guest', msg.code);
            if (!isCurrent()) { fail('signaling-closed'); break; }
            if (settled) break;
            markNegotiating(); startClock(); listen(); break;
          }
          if (options.reserved) {
            if (msg.role !== role) { fail('not-found'); break; }
            if (role === 'host') { if (msg.peer !== false) { markNegotiating(); guard(offer()); } } else { markNegotiating(); listen(); }
            break;
          }
          if (role === 'host') { askPeer(); break; }   // a rejoining host: the guest says `ready`
          // A rejoin takes whichever seat is free (its old socket may still hold its own): who offers goes by `role`, the server only relays.
          if (rejoin) { sayReady(); break; }
          if (msg.role !== 'guest') { fail('not-found'); break; }   // the host left: nobody to offer
          markNegotiating();
          listen();
          if (msg.wait) hostWait(msg.wait);
          break;
        }
        case 'peer-joined':
          if (!metadata(msg, true)) break;
          const returned = hostAway && role === 'guest';
          hostWait(null);
          useIce(msg.ice);
          if (returned) listen();   // again, with what the server named for this pairing
          if (!rejoin) { if (role === 'host') { markNegotiating(); startClock(); guard(offer()); } }
          else if (role === 'guest') sayReady();   // a new socket: whatever the host heard or offered before is gone
          break;
        case 'peer-left':
          if (exchanged || rejoin) break;   // it opened its channel and closed the signaling first, ours is on its way; or it comes back
          if (search) { fail('peer-left'); break; }   // the room is no longer listed: nobody to wait for
          if (role === 'guest') fail('not-found'); else { drop(); negotiating = false; onPeerGone?.(); }   // the next guest starts a new negotiation
          break;
        case 'signal': {
          const { data } = msg;
          if (data.kind === 'ready') { if (role === 'host' && rejoin && data.listener) guard(offer(data.listener)); break; }
          if (!pc) break;
          if (data.kind === 'offer' && role === 'guest') {
            if (!rejoin || data.listener === listener) guard(answer(data.sdp));   // else an offer to a listener we have replaced
          }
          else if (data.kind === 'answer' && role === 'host') { exchanged = true; guard(setRemote('answer', data.sdp)); }
          else if (data.kind === 'ice') {
            diag.remote.push(candidateTypeOf((data.candidate as { candidate?: unknown } | null)?.candidate));
            if (remoteSet) guard(addCandidate(pc, data.candidate));
            else pending.push(data.candidate);
          }
          break;
        }
        case 'stun':   // the first message on a socket, so no connection is open yet
          activeIce = base = [{ urls: msg.urls }];
          diag.servers = newDiagnostics(base, iceServerSource).servers;
          break;
        case 'turn':
          if (refreshing && msg.request === refreshRequest) {
            if (msg.turnUnavailable) notifyTurnUnavailable(msg.turnUnavailable);
            finishRefresh(msg.ice);
          }
          break;
        case 'error':
          if (msg.code === 'event-expired' || msg.code === 'event-unavailable') { failEvent(msg.code); break; }
          if (exchanged) break;   // a relay to a peer that already left
          if (rejoin && msg.code === 'bad-request') break;   // a relay met an empty seat: its owner hears `ready` when it is back
          fail(msg.code === 'not-found' || msg.code === 'full' || msg.code === 'queue-full' || msg.code === 'ranked-pass' || msg.code === 'ranked-failed' ? msg.code : msg.code === 'expired' ? 'room-expired' : 'signaling-closed');
          break;
      }
    }
    offs.push(signaling.onMessage(onMessage));

    /** A rejoining host cannot offer before the guest listens. The guest may not have noticed the loss yet: an inert `ready` tells it that the host looks for it. */
    function askPeer(): void { send({ kind: 'ready', listener: 0 }); }
    function resumeMember(): void {
      if (role === 'guest') { sayReady(); return; }
      askPeer();   // also with a `ready` at hand: that listener may be gone since, and a guest that still listens ignores this
      if (rejoin?.peerReady) guard(offer(rejoin.peerReady));
    }
    function finishRefresh(ice?: readonly IceServer[]): void {
      if (settled || !refreshing) return;
      refreshing = false;
      clearTimeout(refreshTimer);
      if (!isCurrent()) { fail('signaling-closed'); return; }
      useIce(ice);
      const pair = refreshPair; refreshPair = undefined;
      if (pair) onMessage({ ...pair, ...(ice ? { ice: [...ice] } : {}) }); else resumeMember();
      for (const msg of signalBuffer.splice(0)) onMessage(msg);
    }

    function requestTurn(): void {
      refreshing = true;
      refreshRequest = nextTurnRequest++;
      refreshTimer = setTimeout(() => finishRefresh(), Math.min(TURN_REFRESH_WAIT_MS, timeoutMs));
      signaling.send({ t: 'turn', ...reuseHint, request: refreshRequest });
    }
    if (!isCurrent()) { fail('signaling-closed'); return; }
    if (abort?.aborted) { cancel(); return; }
    abort?.addEventListener('abort', cancel);
    offs.push(() => abort?.removeEventListener('abort', cancel));
    if (options.role === 'ranked') {
      const { pass, onTicket, onOtherMode } = options.ranked;
      // Not in `offs`: the ticket may come after the channel opened, while the caller still owns the socket.
      signaling.onMessage(msg => { if (msg.t === 'ticket' && isCurrent()) onTicket(msg.ticket); });
      offs.push(signaling.onMessage(msg => { if (msg.t === 'ranked-other' && isCurrent()) onOtherMode?.(msg.waiting); }));
      signaling.send({ t: 'ranked', build: options.ranked.build, pass, ...reuseHint });
    } else if (options.role === 'quick') signaling.send({ t: 'quick', build: options.quick.build, ...reuseHint, ...(playlist ? { playlist } : {}), ...(options.quick.playtest ? { playtest: true } : {}) });
    else if (options.reserved) signaling.send({ t: 'join', code: options.code, seat: options.reserved.seat, ...reuseHint });
    else if (options.rejoin) {
      if (!options.rejoin.reuse) signaling.send({ t: 'join', code: options.code, seat: options.rejoin.seat, ...reuseHint });
      else {
        const expires = Number(turnUser?.split(':')[0]) * 1000;
        if (allowTurn && turn && (!cached || !Number.isFinite(expires) || expires - Date.now() < TURN_REFRESH_BEFORE_MS)) {
          requestTurn();
        } else {
          if (cached) useIce(cached);
          resumeMember();
        }
      }
    } else if (options.role === 'host') signaling.send({ t: 'create', ...options.card, ...reuseHint, ...(playlist ? { playlist } : {}) });
    else signaling.send({ t: 'join', code: options.code, ...reuseHint });
  });
}
