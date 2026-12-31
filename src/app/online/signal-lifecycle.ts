import { SIGNAL_REPLACED } from '@wobble/shared/protocol';
import { createSignalSession, type SignalSession } from './signal-session';
import type { Signaling } from '../../net/signaling';
import type { Spectators } from '@wobble/shared/protocol';
import { FRIENDS_CAN_WATCH } from '../../config/net';

/** How often the host checks whether the match flag it told the server is still true. */
const MATCH_FLAG_POLL_MS = 1000;

export interface SignalLifecyclePorts {
  /** A new signaling socket. */
  connect(): Signaling;
  /** This side hosts the room. */
  isHost(): boolean;
  /** A match runs right now. */
  running(): boolean;
  /** Who may watch the match of this room, when its host was asked (#2895). */
  spectators?(): Spectators | undefined;
  /** The other side said `ready`: during a match it looks for a new link, whether or not this side has noticed a loss. */
  peerAsks?(): void;
  /** The socket in use ended by itself, not through `close()`. */
  socketLost?(): void;
  /** A newer connection took this page's seat (#3210). */
  replaced?(): void;
}

export interface SignalLifecycle {
  /** What the socket heard; closing and opening go through the lifecycle, so the poll follows the socket. */
  readonly session: Omit<SignalSession, 'open' | 'close'>;
  /** A new socket: nothing was announced on it yet, and the match flag is watched while it is open. */
  open(): Signaling;
  close(): void;
  /** The player leaves the room: the server hears it, then the socket closes. */
  leave(): void;
  /**
   * Tries a new socket beside `old`, which may be dead, and changes to it only when it opens (`replaced` runs first). Until then
   * the old one stays: a close that reaches the server would tell the other player that this one left. Changes nothing once
   * `old` is no longer the socket in use. `failed` runs when the new one ends without opening. Returns the cancel.
   */
  renew(old: Signaling, on: { replaced(): void; failed(): void }): () => void;
  /** The host says who may watch and whether a match runs; the server holds a lost seat only while it does. Sent once per change and per socket. */
  announce(): void;
}

/** The signaling socket of a session with the match flag the host keeps telling the server. */
export function createSignalLifecycle(ports: SignalLifecyclePorts): SignalLifecycle {
  const signal = createSignalSession();
  /** What the host last told the server on this socket (`match` message); undefined until it did. A new socket starts over. */
  let announced: boolean | undefined;
  /** Whether this server takes this player's word on who may watch, and what it was told. */
  let watch: { takes?: boolean; told?: Spectators } = {};
  function announce(): void {
    const sig = signal.current();
    if (signal.state !== 'member' || !sig) return;
    if (FRIENDS_CAN_WATCH) {   // before the match starts for the server, so that it never shows one that nobody may watch
      const who = watch.takes ? ports.spectators?.() : undefined;
      if (who && who !== watch.told) { watch.told = who; sig.send({ t: 'spectators', who }); }
    }
    if (!ports.isHost()) return;
    const running = ports.running();
    if (announced === running) return;
    announced = running;
    sig.send({ t: 'match', running });
  }
  let closing = false;
  /** A match ends in several places (result, forfeit, AFK, lost link): while a signaling socket is open, look at the phase once a second instead of hooking each one. */
  let flagTimer: ReturnType<typeof setInterval> | undefined;
  function use(connect: () => Signaling): Signaling {
    const s = signal.open(connect);
    announced = undefined;
    if (FRIENDS_CAN_WATCH) {
      watch = {};
      s.onMessage(m => { if (signal.current() === s && (m.t === 'room' || m.t === 'joined')) watch.takes = m.spectators; });
    }
    s.onMessage(m => { if (signal.current() === s && m.t === 'signal' && m.data.kind === 'ready') ports.peerAsks?.(); });
    s.onClose(code => {
      if (signal.current() !== s || closing) return;
      if (code === SIGNAL_REPLACED) ports.replaced?.(); else ports.socketLost?.();
    });
    flagTimer ??= setInterval(announce, MATCH_FLAG_POLL_MS);
    return s;
  }
  function close(): void {
    closing = true;
    try { signal.close(); } finally { closing = false; }
    if (flagTimer !== undefined) { clearInterval(flagTimer); flagTimer = undefined; }
  }
  return {
    session: signal,
    open: () => use(ports.connect),
    renew(old, { replaced, failed }) {
      const next = ports.connect();
      let settled = false;
      next.onOpen(() => {
        if (settled) return;
        settled = true;
        if (signal.current() !== old) { next.close(); return; }
        replaced();
        use(() => next);
        old.close();
      });
      next.onClose(() => { if (!settled) { settled = true; failed(); } });
      return () => { if (!settled) { settled = true; next.close(); } };
    },
    close,
    leave() {
      if (signal.state === 'member') signal.current()?.send({ t: 'leave' });
      close();
    },
    announce,
  };
}
