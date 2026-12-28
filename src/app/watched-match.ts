import type { WatchServerMsg } from '@wobble/shared/protocol';
import { LivePlayer } from '../game/live-player';
import { watchedMatchDoc } from '../game/online-log';
import type { WatchSocket } from '../net/watch-socket';
import { SIM_VERSION } from '../sim/version';
import type { LiveMatchPhase, LiveMatchView } from '../ui/contracts/live-watch';
import { inCourtColors, type LiveWatchDeps, type WatchHost, type WatchedMatch } from './live-watch';

export { connectWatch } from '../net/watch-socket';

/** A shorter stop is a slow connection that nobody has to read about. */
const WAIT_MS = 2_000;

type EndReason = Extract<LiveMatchPhase, 'over' | 'unavailable' | 'lost'>;
interface Watched { id: string; socket: WatchSocket | null; player: LivePlayer | null; looks: LiveMatchView['looks']; kind: LiveMatchView['kind']; viewers: number; end: EndReason | null; /** The match is over, and the socket waits for the next one of the same players. */ rematch: boolean; stoppedAt: number | null }

/** The one match this player watches (#2895). It loads with the spectator screen: nobody needs it, or the socket behind `connect`, before. */
export function createWatchedMatch(d: LiveWatchDeps, host: WatchHost, connect: (id: string, pass: string | null) => WatchSocket): WatchedMatch {
  let watched: Watched | null = null;

  function start(id: string): void {
    close();
    const w: Watched = watched = { id, socket: null, player: null, looks: null, kind: null, viewers: 0, end: null, rematch: false, stoppedAt: null };
    const socket = w.socket = connect(id, host.pass());
    socket.onMessage(msg => { if (watched === w && (!w.end || w.rematch)) receive(w, msg); });
    socket.onClose(() => { if (watched !== w) return; if (!w.end) end(w, 'lost'); else if (w.rematch) end(w, w.end); });
    d.changed();
  }
  function receive(w: Watched, msg: WatchServerMsg): void {
    switch (msg.t) {
      case 'match': {
        const doc = msg.head.sim === SIM_VERSION && (!w.player || w.rematch) ? watchedMatchDoc(msg.head, msg.id) : null;
        if (!doc) { end(w, 'unavailable'); return; }
        w.player?.dispose();
        w.id = msg.id; w.end = null; w.rematch = false; w.stoppedAt = null;
        w.looks = inCourtColors(msg.head.looks); w.kind = msg.kind; w.viewers = msg.viewers;
        d.session.replayPlayer = w.player = new LivePlayer(doc, msg.to);
        break;
      }
      case 'inputs': if (!w.player?.append(msg) || w.player.status === 'broken') end(w, 'unavailable'); return;
      case 'viewers': w.viewers = msg.n; break;
      case 'end': end(w, msg.reason, msg.rematch); return;
      case 'error':
        if (msg.code !== 'full') { end(w, 'unavailable'); return; }
        close(); host.full();
        return;
    }
    d.changed();
  }
  /** What is already here still plays, except when the match may not be shown any more. */
  function end(w: Watched, reason: EndReason, rematch = false): void {
    w.end = reason; w.rematch = rematch;
    if (!rematch) w.socket?.close();
    if (reason === 'unavailable') w.player?.dispose(); else w.player?.finish();
    d.changed();
  }
  function close(): void {
    const w = watched;
    if (!w) return;
    watched = null;
    w.socket?.close();
    w.player?.dispose();
    if (d.session.replayPlayer === w.player) d.session.replayPlayer = null;
  }
  function phase(w: Watched): LiveMatchPhase {
    const status = w.player?.status;
    if (status === 'broken') return 'unavailable';
    if (w.end && (!status || status === 'over')) return w.end;
    if (status !== 'waiting') { w.stoppedAt = null; return status === 'playing' ? 'live' : 'connecting'; }
    w.stoppedAt ??= d.now();
    return d.now() - w.stoppedAt >= WAIT_MS ? 'waiting' : 'live';
  }

  return {
    get view() {
      const w = watched;
      if (!w) return null;
      const m = w.player?.match, score = w.player?.doc?.rules.setsMode === 1 ? m?.score : m?.sets;
      return { phase: phase(w), looks: w.looks, kind: w.kind, viewers: w.viewers, score: score ?? [0, 0], winner: w.player?.winner ?? null, rematch: w.rematch };
    },
    start,
    again() { if (watched) start(watched.id); },
    close,
  };
}
