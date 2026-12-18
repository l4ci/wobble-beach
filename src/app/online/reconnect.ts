import type { IceServer } from '../../config/net';
import { ConnectError, type connectPeer, type ConnectOptions, type PeerLink } from '../../net/webrtc';
import type { Attempt } from './attempt';
import type { SignalLifecycle } from './signal-lifecycle';
import type { EventPlaylist, WeeklyEventDescriptor } from '@wobble/shared/protocol';

/** Pause between two tries to find the other side again inside the match deadline. */
const RELINK_RETRY_MS = 500;
/** After `full` (the old socket may still hold the seat) the pause doubles up to this, so one stuck seat does not use up the join and ICE budgets. */
const RELINK_FULL_MAX_MS = 4000;

/**
 * The link of one attempt: `none` until a link is watched (and again once the attempt released it), `up` while it is open,
 * `down` from its close until a reconnect found a new one, `relinking` while a reconnect loop looks for it.
 */
export type LinkState = 'none' | 'up' | 'down' | 'relinking';

/** The part of an attempt's state the reconnect loop reads and writes. */
export interface RelinkState {
  linkState: LinkState;
  /** The DTLS fingerprint of the peer the match began with: a reconnect is accepted only from it, never from whoever took the freed seat. */
  pinned: string | null;
}

/** The signaling socket the loop rejoins on: what it heard, and a new socket when the old one is dead. */
export type RelinkSignal = Pick<SignalLifecycle, 'open' | 'close' | 'announce'> & { session: Pick<SignalLifecycle['session'], 'current' | 'state' | 'heardReady' | 'seat'> };

export interface ReconnectPorts<S extends RelinkState> {
  playlist?(): EventPlaylist | undefined;
  onPlaylist?(g: Attempt<S>, playlist: WeeklyEventDescriptor | null, serverTime?: number): void;
  /** Prepares the certificate and base list before the transport starts. */
  withCertificate(g: Attempt<S>, start: (servers: readonly IceServer[], certificate: RTCCertificate | undefined) => Promise<PeerLink>): Promise<PeerLink>;
  connectPeer: typeof connectPeer;
  /** The same service-level cache as the initial pairing, including replacement sockets. */
  turn: NonNullable<ConnectOptions['turn']>;
  allowTurn?: boolean;
  onTurnUnavailable?: ConnectOptions['onTurnUnavailable'];
  signal: RelinkSignal;
  conn(): { role: 'host' | 'guest' | null; code: string };
  match: {
    checkDeadlines(): void;
    reconnectDeadline(): number | null;
    holdsResult(): boolean;
    linkRestored(channel: PeerLink['channel']): void;
  };
  phase(): string;
  reconnectSince(): number | null;
  /** A new link stands: the match goes on over it. False (and `l` closed) when `g` was superseded. */
  adopt(g: Attempt<S>, l: PeerLink): boolean;
  changed(): void;
  now(): number;
}

export interface Reconnect<S extends RelinkState> {
  /** Retries a held match or terminal result replay until the shared deadline. */
  reconnect(g: Attempt<S>): Promise<void>;
}

export function createReconnect<S extends RelinkState>(ports: ReconnectPorts<S>): Reconnect<S> {
  const { signal, match } = ports;
  /** Attempts with a loop running: a second request for the same attempt is refused, a later attempt starts its own. A new link is `up` before its loop ends, so the state alone cannot say it. */
  const looping = new WeakSet<Attempt<S>>();
  /**
   * Finds the other side again in the room under the same code; nobody leaves the room for it. The socket is the one
   * that is open: a member says where it is, one outside joins again, and a dead one is replaced by a new one that joins.
   * Refuses when the session this attempt belongs to is over: the shared socket and role are the next session's then.
   */
  async function relink(g: Attempt<S>, timeoutMs: number): Promise<PeerLink> {
    const started = ports.now();
    return ports.withCertificate(g, (iceServers, certificate) => {
      const remaining = timeoutMs - (ports.now() - started);
      if (!g.isCurrent() || remaining <= 0) throw new ConnectError('timeout');
      // This attempt owns this socket: a late settle must never touch a later session.
      let mine = signal.session.current();
      if (!mine || signal.session.state === 'dead') {
        signal.close();
        mine = signal.open();
      }
      const c = ports.conn();
      return ports.connectPeer({
        role: c.role!, code: c.code, signaling: mine, iceServers, iceServerSource: 'fallback', certificate, timeoutMs: remaining, keepSignaling: true,
        turn: ports.turn, allowTurn: ports.allowTurn, onTurnUnavailable: ports.onTurnUnavailable, isCurrent: g.isCurrent,
        playlist: ports.playlist?.(), onPlaylist: (event, time) => { if (g.isCurrent()) ports.onPlaylist?.(g, event, time); },
        rejoin: { reuse: signal.session.state === 'member', peerReady: c.role === 'host' ? signal.session.heardReady : undefined, seat: signal.session.seat },
      }).finally(() => { if (!g.isCurrent()) mine.close(); });
    });
  }
  /** A committed result may need replay after loss; the match stays ended during that bounded recovery. */
  const canRelink = (): boolean => ports.phase() === 'reconnecting' || (match.holdsResult() && ports.reconnectSince() !== null);
  return {
    async reconnect(g) {
      if (!g.isCurrent() || looping.has(g)) return;
      looping.add(g);
      g.run(r => { r.linkState = 'relinking'; });
      let fulls = 0;
      try {
        while (g.isCurrent() && canRelink()) {
          match.checkDeadlines();
          const deadline = match.reconnectDeadline();
          if (!canRelink() || deadline === null || ports.now() >= deadline) { ports.changed(); return; }
          try {
            const l = await relink(g, deadline - ports.now());
            if (!g.isCurrent()) { l.close(); return; }
            // Anyone with the room code may take the freed seat: only the peer the match began with gets the seed and the match.
            const pinned = g.run(r => r.pinned) ?? null;
            if (pinned === null || l.remoteFingerprint !== pinned) { l.close(); throw new ConnectError('peer-left'); }
            // A suspended tab may not have ticked while the transport promise was pending.
            match.checkDeadlines();
            const currentDeadline = match.reconnectDeadline();
            if (!canRelink() || currentDeadline === null || ports.now() >= currentDeadline) {
              l.close(); ports.changed(); return;
            }
            if (!ports.adopt(g, l)) return;
            match.linkRestored(l.channel);
            ports.changed();
            signal.announce();   // a new socket: re-state whether the match runs
            return;
          } catch (e) {
            if (!g.isCurrent()) return;
            const pause = e instanceof ConnectError && e.reason === 'full' ? Math.min(RELINK_RETRY_MS * 2 ** fulls++, RELINK_FULL_MAX_MS) : RELINK_RETRY_MS;
            await new Promise<void>(resolve => { setTimeout(resolve, pause); });
          }
        }
      } finally {
        looping.delete(g);
        g.run(r => { if (r.linkState === 'relinking') r.linkState = 'down'; });   // an adopted link is `up` already
      }
    },
  };
}
