import type { Signaling } from '../../net/signaling';
import type { IceServer } from '../../config/net';
import type { WatchAsk, WeeklyEventDescriptor } from '@wobble/shared/protocol';

/** `outside`: open, but the server has not seated it (not yet, or its join failed); `dead`: a new socket is needed. */
export type SignalState = 'dead' | 'outside' | 'member';

/**
 * The signaling socket stays open for the whole session: the room (and its code) lives as long as one member is in it.
 * This holds the socket and what it heard: whether the server seated it, the seat token, the guest's last `ready`.
 */
export interface SignalSession {
  readonly playlist: WeeklyEventDescriptor | null;
  /** Follows a new socket; the caller keeps ownership of the previous one (`close` first when needed). */
  open(connect: () => Signaling): Signaling;
  /** The open socket; null when there is none. */
  current(): Signaling | null;
  close(): void;
  readonly state: SignalState;
  /** The listener of the guest's last `ready` on this socket since the link was last up: a rejoining host offers to it at once. */
  readonly heardReady: number | undefined;
  forgetReady(): void;
  /** The seat token the server gave this client in the room (`room` or `joined`): a rejoin presents it to get its freed seat back. */
  readonly seat: string | undefined;
  forgetSeat(): void;
  /** The seat of a page that was closed (#2964). */
  holdSeat(token: string): void;
  /** The server paired the current quick socket (`peer-joined` or `joined`): closing before is "nobody there", after is a failed pairing. */
  readonly paired: boolean;
  /** The current socket opened (it reached the server); false for one that is still connecting or never could. */
  readonly opened: boolean;
  /** What the server last asked for spectators on this socket (#2895), a new object each time; null: this server cannot show matches, or not yet. */
  readonly watch: WatchAsk | null;
  /** How many watch this match, as the server last said on this socket; 0 as well when nobody can. */
  readonly viewers: number;
  /** Another match begins: the number of the one before is over. */
  forgetViewers(): void;
  /** Whether online matches keep both sides in step (#2925): on, unless the server said otherwise on this socket. */
  readonly align: boolean;
  /** The STUN server the game server named last (#2935). A new socket keeps it until its server speaks; one that stays open hears it only once. */
  readonly stun: readonly IceServer[];
  /** The latest room observation explicitly removed the other seat. */
  readonly peerGone: boolean;
}

export function createSignalSession(): SignalSession {
  let sig: Signaling | null = null;
  let state: SignalState = 'dead';
  let heardReady: number | undefined;
  let seat: string | undefined;
  let paired = false, peerGone = false, opened = false;
  let playlist: WeeklyEventDescriptor | null = null;
  let watch: WatchAsk | null = null, viewers = 0;
  let align = true;
  let stun: readonly IceServer[] = [];
  return {
    open(connect) {
      const s = connect();
      sig = s;
      state = 'outside'; heardReady = undefined; paired = false; peerGone = false; opened = false; watch = null; viewers = 0; align = true;
      s.onClose(() => { if (sig === s) state = 'dead'; });
      s.onOpen(() => { if (sig === s) opened = true; });
      s.onMessage(m => {
        if (sig !== s) return;
        if (m.t === 'room' || m.t === 'joined' || m.t === 'peer-joined' || m.t === 'playlist') playlist = m.playlist ?? null;
        if (m.t === 'room' || m.t === 'joined') { state = 'member'; seat = m.seat; }
        if (m.t === 'watch') { watch = m; if (!m.on) viewers = 0; }
        if (m.t === 'viewers') viewers = m.n;
        if (m.t === 'align') align = m.on;
        if (m.t === 'stun') stun = [{ urls: m.urls }];
        if (m.t === 'peer-left') peerGone = true;
        if (m.t === 'joined' && m.peer === false) { paired = false; peerGone = true; }
        else if (m.t === 'peer-joined' || m.t === 'joined') { paired = true; peerGone = false; }
        else if (m.t === 'signal' && m.data.kind === 'ready') heardReady = m.data.listener;
      });
      return s;
    },
    current: () => sig,
    close() { sig?.close(); sig = null; state = 'dead'; },
    get state() { return state; },
    get heardReady() { return heardReady; },
    forgetReady() { heardReady = undefined; },
    get seat() { return seat; },
    forgetSeat() { seat = undefined; playlist = null; },
    holdSeat(token) { seat = token; },
    get playlist() { return playlist; },
    get paired() { return paired; },
    get opened() { return opened; },
    get watch() { return watch; },
    get viewers() { return viewers; },
    forgetViewers() { viewers = 0; },
    get align() { return align; },
    get stun() { return stun; },
    get peerGone() { return peerGone; },
  };
}
