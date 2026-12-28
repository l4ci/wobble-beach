import type { IceServer } from '../../config/net';
import { ConnectError } from '../../net/connect-error';
import type { connectPeer, ConnectOptions, PeerLink } from '../../net/webrtc';
import type { Attempt } from './attempt';
import type { SignalLifecycle } from './signal-lifecycle';
import type { EventPlaylist, WeeklyEventDescriptor } from '@wobble/shared/protocol';

/** Pause between two tries to find the other side again inside the match deadline. */
const RELINK_RETRY_MS = 500;
/** After `full` (the old socket may still hold the seat) the pause doubles up to this, so one stuck seat does not use up the join and ICE budgets. */
const RELINK_FULL_MAX_MS = 4000;
/** How long another link is looked for while the old one is still in use. */
const PREPARE_MS = 15_000;
/** A socket that leaves a question to the server unanswered this long may be dead without knowing it (the phone left its network): a new one is tried beside it, and again this long after a failed trial. */
const SIGNAL_SILENT_MS = 3000;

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
export type RelinkSignal = Pick<SignalLifecycle, 'open' | 'close' | 'renew' | 'announce'> & { session: Pick<SignalLifecycle['session'], 'current' | 'state' | 'heardReady' | 'seat'> };

export interface ReconnectPorts<S extends RelinkState> {
  /** The match runs, or its result may still need the link. */
  linkNeeded(): boolean;
  playlist?(): EventPlaylist | undefined;
  onPlaylist?(g: Attempt<S>, playlist: WeeklyEventDescriptor | null, serverTime?: number): void;
  /** Prepares the certificate and the known STUN server before the transport starts. */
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
    linkLost(): void;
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
  /**
   * The link of `g` may be going: looks for another one while the match stays on the old one, and changes over once the new
   * one is open. When the old one ends first, `reconnect` goes on with the try that is already under way. `more` is asked before each
   * connection; a later call without it lifts that limit.
   */
  prepare(g: Attempt<S>, more?: () => boolean): Promise<void>;
  /** The old link works again: a new one is not needed. Nothing once the match counts it as lost. */
  recovered(g: Attempt<S>): void;
}

/** One search for a link. */
interface Search {
  stop: AbortController;
  /** The new link is open here, so the other side may change over to it at any moment: `recovered` no longer takes it back. */
  open: boolean;
  /** Whether it may ask for one more connection while the old link is in use. An early search has a budget (`EARLY_MAX`), others do not. */
  more(): boolean;
  /** Play went on over the old link meanwhile: no further try when the open one fails. */
  over: boolean;
  /** The old link ended: no reason to wait for the new one any longer. */
  lost(): void;
}

export function createReconnect<S extends RelinkState>(ports: ReconnectPorts<S>): Reconnect<S> {
  const { signal, match } = ports;
  /** Attempts with a loop running: a second request for the same attempt is refused, a later attempt starts its own. A new link is `up` before its loop ends, so the state alone cannot say it. */
  const looping = new WeakMap<Attempt<S>, Search>();
  /**
   * Finds the other side again in the room under the same code; nobody leaves the room for it. The socket is the one
   * that is open: a member says where it is, one outside joins again, and a dead one is replaced by a new one that joins.
   * Refuses when the session this attempt belongs to is over: the shared socket and role are the next session's then.
   */
  async function relink(g: Attempt<S>, timeoutMs: number, stop: AbortSignal): Promise<PeerLink> {
    const started = ports.now();
    return ports.withCertificate(g, (iceServers, certificate) => {
      const remaining = timeoutMs - (ports.now() - started);
      if (!g.isCurrent() || stop.aborted || remaining <= 0) throw new ConnectError('timeout');
      // This attempt owns this socket: a late settle must never touch a later session.
      let mine = signal.session.current();
      if (!mine || signal.session.state === 'dead') {
        signal.close();
        mine = signal.open();
      }
      const c = ports.conn();
      const reuse = signal.session.state === 'member', give = new AbortController(), giveUp = () => give.abort();
      stop.addEventListener('abort', giveUp);
      const used = mine;
      let dropTrial = (): void => {}, silent: ReturnType<typeof setTimeout> | undefined;
      /** One trial at a time: a slow network gets the time it needs, the next trial starts after this one failed. */
      const waitForAnswer = (): void => {
        silent = setTimeout(() => {
          if (g.isCurrent() && signal.session.current() === used) dropTrial = signal.renew(used, { replaced: giveUp, failed: waitForAnswer });
        }, SIGNAL_SILENT_MS);
      };
      if (reuse) waitForAnswer();
      const heard = (): void => { clearTimeout(silent); dropTrial(); };
      const unhear = mine.onMessage(heard);
      if (reuse) mine.send({ t: 'event-info' });   // the server always answers it; the other player may have nothing to say
      return ports.connectPeer({
        role: c.role!, code: c.code, signaling: mine, iceServers, iceServerSource: 'fallback', certificate, timeoutMs: remaining, keepSignaling: true,
        turn: ports.turn, allowTurn: ports.allowTurn, isCurrent: g.isCurrent, abort: give.signal,
        onTurnUnavailable: reason => { if (canRelink()) ports.onTurnUnavailable?.(reason); },   // the match still runs on the old link: no news for the player
        playlist: ports.playlist?.(), onPlaylist: (event, time) => { if (g.isCurrent()) ports.onPlaylist?.(g, event, time); },
        rejoin: { reuse, peerReady: c.role === 'host' ? signal.session.heardReady : undefined, seat: signal.session.seat },
      }).finally(() => { heard(); unhear(); stop.removeEventListener('abort', giveUp); if (!g.isCurrent()) mine.close(); });
    });
  }
  /** A committed result may need replay after loss; the match stays ended during that bounded recovery. */
  const canRelink = (): boolean => ports.phase() === 'reconnecting' || (match.holdsResult() && ports.reconnectSince() !== null);
  /**
   * The old link stays in use until the new one has carried a message. Each side says something as soon as its end is open (a ping that
   * asks for no answer), so both hear one. The old link's end ends the wait; false when the new link ends first, or is not `wanted` any more.
   */
  function carries(l: PeerLink, search: Search, wanted: () => boolean): Promise<boolean> {
    let look: ReturnType<typeof setInterval> | undefined;
    return new Promise<boolean>(resolve => {
      search.open = true;
      search.lost = () => resolve(true);
      void l.heard.then(search.lost);
      l.onClose(() => resolve(false));
      look = setInterval(() => { if (!wanted()) resolve(false); }, RELINK_RETRY_MS);
      l.channel.send({ t: 'netPing', n: 0 });
    }).finally(() => { clearInterval(look); });
  }
  async function loop(g: Attempt<S>, more = (): boolean => true): Promise<void> {
    const stop = new AbortController(), preparedUntil = ports.now() + PREPARE_MS;
    const search: Search = { stop, open: false, over: false, more, lost() {} };
    looping.set(g, search);
    let fulls = 0;
    /** Until when to look: the match deadline once the match counts the link as lost, before that the time to prepare another one. */
    const deadlineOf = (): number | null => { match.checkDeadlines(); return canRelink() ? match.reconnectDeadline() : ports.linkNeeded() ? preparedUntil : null; };
    const wanted = (deadline: number | null): deadline is number => deadline !== null && ports.now() < deadline;
    try {
      while (g.isCurrent() && !stop.signal.aborted) {
        const deadline = deadlineOf();
        if (!wanted(deadline)) { ports.changed(); return; }
        if (!canRelink() && !search.more()) return;
        try {
          const l = await relink(g, deadline - ports.now(), stop.signal);
          if (!g.isCurrent() || stop.signal.aborted) { l.close(); return; }
          // Anyone with the room code may take the freed seat: only the peer the match began with gets the seed and the match.
          const pinned = g.run(r => r.pinned) ?? null;
          if (pinned === null || l.remoteFingerprint !== pinned) { l.close(); throw new ConnectError('peer-left'); }
          if (!canRelink() && !await carries(l, search, () => g.isCurrent() && wanted(deadlineOf()))) { l.close(); throw new ConnectError('peer-left'); }
          // A suspended tab may not have ticked while the transport promise was pending.
          if (!g.isCurrent() || !wanted(deadlineOf())) { l.close(); ports.changed(); return; }
          if (!canRelink()) match.linkLost();   // the match ran on over the old link until now
          if (!ports.adopt(g, l)) return;
          match.linkRestored(l.channel);
          ports.changed();
          signal.announce();   // a new socket: re-state whether the match runs
          return;
        } catch (e) {
          if (!g.isCurrent() || stop.signal.aborted || (search.over && !canRelink())) return;
          search.open = false;
          const pause = e instanceof ConnectError && e.reason === 'full' ? Math.min(RELINK_RETRY_MS * 2 ** fulls++, RELINK_FULL_MAX_MS) : RELINK_RETRY_MS;
          await new Promise<void>(resolve => { setTimeout(resolve, pause); });
        }
      }
    } finally {
      if (looping.get(g) === search) {
        looping.delete(g);
        g.run(r => { if (r.linkState === 'relinking') r.linkState = 'down'; });   // an adopted link is `up` already
      }
    }
  }
  return {
    async reconnect(g) {
      if (!g.isCurrent()) return;
      g.run(r => { if (r.linkState !== 'up') r.linkState = 'relinking'; });
      const search = looping.get(g);
      if (search) search.lost(); else await loop(g);
    },
    async prepare(g, more) {
      const search = looping.get(g);
      if (search) { search.over = false; if (!more) search.more = () => true; }
      else if (g.isCurrent() && !canRelink() && ports.linkNeeded()) await loop(g, more);
    },
    recovered(g) {
      const search = looping.get(g);
      if (!search || canRelink()) return;
      search.over = true;
      if (search.open) return;
      search.stop.abort();
      looping.delete(g);
    },
  };
}
