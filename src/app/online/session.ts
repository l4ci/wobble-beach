import type { MatchTicket, WeeklyEventDescriptor } from '@wobble/shared/protocol';
import type { IceServer } from '../../config/net';
import type { RuleInputs } from '../../config/rules';
import type { HandshakeGuest, HandshakeHost, HandshakeResult } from '../../net/handshake';
import type { HelloInbox } from '../../net/hello-inbox';
import type { Signaling } from '../../net/signaling';
import { ConnectError, type ConnectCommon, type ConnectOptions, type PeerLink } from '../../net/webrtc';
import { startGate } from '../start-gate';
import { createAttempts, type Attempt, type Attempts } from './attempt';
import type { ConnectAttempt } from './connect-report';
import type { EventAttempt } from './event-session';
import type { RankedWait } from './seat-tickets';
import { createSignalLifecycle, type SignalLifecycle } from './signal-lifecycle';
import type { LinkState } from './reconnect';

/** What one connect attempt owns; a fresh record is where every reset starts. Reached only through `Attempt.run`. */
export interface OnlineAttemptState {
  event: EventAttempt;
  rematchToken: number;
  /** The running handshake, tagged by role so the host side is reached without a cast. */
  hs: { role: 'host'; shake: HandshakeHost } | { role: 'guest'; shake: HandshakeGuest } | null;
  link: PeerLink | null;
  /** Where the link is: none yet, up, down since its close, or being looked for again. */
  linkState: LinkState;
  /** The guest's tap on the link: a rematch hello that comes before the guest asked for one is kept for its handshake. */
  inbox: HelloInbox | null;
  /** The host's finished handshake, waiting for the start. */
  ready: HandshakeResult | null;
  /** The DTLS fingerprint of the peer the match began with: a reconnect is accepted only from it, never from whoever took the freed seat. */
  pinned: string | null;
  /** This guest attempt came from a room link; set by `join`. */
  viaLink: boolean;
  /** Accepted challenge rules: exact guest expectation and first-link host auto-start only. */
  challengeRules: RuleInputs | null;
  /** The failure report of the connect in progress; null once the match began. */
  report: ConnectAttempt | null;
  /** The server ticket of the next match: the host's issued one, the guest's joined one (#1329). Taken by `begin`. */
  ticket: MatchTicket | null;
  /** Ranked (#1330): the ticket the server sends on the socket for this pairing, and the wait for it. */
  ranked: RankedWait;
}
export type OnlineAttempt = Attempt<OnlineAttemptState>;

export interface OnlineSessionPorts {
  /** A new signaling socket. */
  connectSignaling(): Signaling;
  /** This side hosts the room. */
  isHost(): boolean;
  /** A match runs right now. */
  running(): boolean;
  /** The attempt's event admission, fresh per attempt. */
  newEvent(): EventAttempt;
  /** The ranked wait of a fresh attempt. */
  newRankedWait(): RankedWait;
  /** The link flag of the match: the attempt released its link. */
  setLink(up: boolean): void;
  /** Something the screens show changed behind their back. */
  changed(): void;
  now(): number;
  /** Survives retries, replacement sockets and new rooms for this page's online service. */
  turn: NonNullable<ConnectOptions['turn']>;
  allowTurn: boolean;
  onTurnUnavailable(): void;
  /** The room's playlist, or the server's, reached the attempt. */
  learnPlaylist(g: OnlineAttempt, event: WeeklyEventDescriptor | null, serverTime?: number): void;
  /** The match code (game-view chunk, #2088), awaited before a new attempt opens its transport; null: nothing to wait for. */
  matchCode(): Promise<unknown> | null;
  /** Skin parts the opponent's look may need (#2091); null when all are loaded. */
  skinParts(): Promise<void> | null;
  /** The page's one DTLS certificate; null: none. */
  certificate(): Promise<RTCCertificate | null> | null;
  iceServers: readonly IceServer[];
}

/** The attempt and its signalling socket: who is current, what an attempt owns, how it is released, and the options every first connect shares. */
export interface OnlineSession {
  /** Every reset supersedes the attempt; superseding releases the old attempt's handshake, socket, link and inbox. */
  readonly attempts: Attempts<OnlineAttemptState>;
  readonly signalLife: SignalLifecycle;
  /** Prepare the page certificate before opening signaling or starting the transport timer. */
  withCertificate(g: OnlineAttempt, start: (servers: readonly IceServer[], certificate: RTCCertificate | undefined) => Promise<PeerLink>): Promise<PeerLink>;
  /** The options every first connect shares (host, guest, quick and Ranked); each adds its role. Opens the attempt's signalling socket. */
  connectCommon(g: OnlineAttempt, iceServers: readonly IceServer[], certificate: RTCCertificate | undefined, timeoutMs: number): Omit<ConnectCommon, 'playlist'>;
}

export function createOnlineSession(ports: OnlineSessionPorts): OnlineSession {
  const signalLife = createSignalLifecycle({ connect: ports.connectSignaling, isHost: ports.isHost, running: ports.running });
  const attempts: Attempts<OnlineAttemptState> = createAttempts<OnlineAttemptState>({
    fresh: () => ({ event: ports.newEvent(), rematchToken: 0, hs: null, link: null, linkState: 'none', inbox: null, ready: null, pinned: null, viaLink: false, challengeRules: null, report: null, ticket: null, ranked: ports.newRankedWait() }),
    release(r) {
      r.event.release();
      r.hs?.shake.close(); r.hs = null;
      signalLife.close();
      r.link?.close(); r.link = null; r.linkState = 'none'; ports.setLink(false);
      r.inbox?.dispose(); r.inbox = null;
    },
  });
  const openSignal = (): Signaling => {
    const sig = signalLife.open();
    const g = attempts.current();
    sig.onMessage(msg => {
      if (msg.t !== 'playlist' || !g.isCurrent()) return;
      if (!g.run(r => r.event.observe(msg.playlist, msg.serverTime))) return;
      ports.changed();
    });
    return sig;
  };
  return {
    attempts,
    signalLife,
    withCertificate(g, start) {
      // The match code (#2088) and the skin parts (#2091) come before the transport: no peer meets this side before it can start.
      const code = ports.matchCode(), parts = ports.skinParts(), cert = ports.certificate();
      const until = code || parts ? Promise.all([code, parts, cert]).then(([, , c]) => c) : cert;
      return new Promise<PeerLink>((resolve, reject) => startGate(g.isCurrent)(until, {
        run: c => { try { resolve(start(ports.iceServers, c ?? undefined)); } catch (e) { reject(e); } },
        failed: reject,
        superseded: () => reject(new ConnectError('signaling-closed')),
      }));
    },
    connectCommon(g, iceServers, certificate, timeoutMs) {
      return {
        signaling: openSignal(), iceServers, iceServerSource: 'fallback', certificate, timeoutMs, keepSignaling: true,
        onNegotiating: () => { g.run(r => { if (r.report) r.report.negotiated = ports.now(); }); },
        turn: ports.turn, allowTurn: ports.allowTurn, onTurnUnavailable: ports.onTurnUnavailable, isCurrent: g.isCurrent, onPlaylist: (event, time) => ports.learnPlaylist(g, event, time),
      };
    },
  };
}
