import { parseWatchList, ROUTES, type WatchLook, type WatchServerMsg } from '@wobble/shared/protocol';
import { LivePlayer } from '../game/live-player';
import { watchedMatchDoc } from '../game/online-log';
import { onlineColors } from '../game/online-match';
import type { Session } from '../game/state';
import type { WatchSocket } from '../net/watch';
import { SIM_VERSION } from '../sim/version';
import type { LiveMatchesView, LiveMatchPhase, LiveMatchView, LiveWatchUi } from '../ui/contracts/live-watch';

/** How old the list may get while it, or only the number of matches, is on screen. */
const REFRESH_MS = { home: Infinity, list: 10_000, strip: 30_000 } as const;
/** How often a list that nobody sees is looked at, so that it loads soon after an own match. */
const HIDDEN_MS = 1_000;
/** A shorter stop is a slow connection that nobody has to read about. */
const WAIT_MS = 2_000;

/** Both addresses sit next to signaling, so a test server moves all three at once. */
export function watchUrls(signalUrl: string): { socket: string; list: string } {
  const base = signalUrl.replace(/\/signal$/, '');
  return { socket: `${base}/watch`, list: `${base.replace(/^ws/, 'http')}${ROUTES.watchMatches.path}?sim=${SIM_VERSION}` };
}

/** Both players as the court shows them: the guest of two equal colours gets another one. */
function inCourtColors([a, b]: readonly [WatchLook, WatchLook]): [WatchLook, WatchLook] {
  const colors = onlineColors([a, b]);
  return [{ ...a, color: colors[0] }, { ...b, color: colors[1] }];
}

export interface LiveWatchDeps {
  session: Pick<Session, 'replayPlayer'>;
  now(): number;
  visible(): boolean;
  /** `pass`: who asks, for the matches only friends may watch (`identify`). */
  fetchList(pass: string | null): Promise<{ status: number; body: unknown }>;
  connect(id: string, pass: string | null): WatchSocket;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  /** The list, or what is known of the match, changed. */
  changed(): void;
  /** Shows the spectator screen and runs `start` once everything that draws a match is loaded. */
  showMatch(start: () => void): void;
  showList(): void;
}

type EndReason = Extract<LiveMatchPhase, 'over' | 'unavailable' | 'lost'>;
interface Watched { id: string; socket: WatchSocket | null; player: LivePlayer | null; looks: LiveMatchView['looks']; kind: LiveMatchView['kind']; viewers: number; end: EndReason | null; /** The match is over, and the socket waits for the next one of the same players. */ rematch: boolean; stoppedAt: number | null }

export interface LiveWatch extends LiveWatchUi {
  /** Another player asks from now on, or nobody who is signed in (null). */
  identify(pass: string | null): void;
}

/**
 * The spectator's side of live watching (#2895): the list of running matches and one watched match. The match runs in `session.replayPlayer`,
 * so nothing of it reaches this player's statistics, quests, rewards, replays or status.
 */
export function createLiveWatch(d: LiveWatchDeps): LiveWatch {
  let list: LiveMatchesView = { state: 'loading', offered: false, running: 0, matches: [], full: false };
  /** Whether the server has live watching, as far as it answered. */
  let there = false;
  let wanted: keyof typeof REFRESH_MS | null = null, timer: unknown = null, loadedAt = -Infinity, failures = 0, request = 0;
  let watched: Watched | null = null, pass: string | null = null;

  const setList = (next: Partial<LiveMatchesView>): void => { list = { ...list, ...next }; d.changed(); };
  function schedule(): void {
    if (timer !== null) d.clearTimeout(timer);
    timer = null;
    if (!wanted || wanted === 'home') return;
    timer = d.setTimeout(due, Math.max(0, REFRESH_MS[wanted] - (d.now() - loadedAt)));
  }
  function due(): void { timer = null; if (d.visible()) void load(); else timer = d.setTimeout(due, HIDDEN_MS); }
  function refresh(): void {
    if (!wanted || (loadedAt !== -Infinity && d.now() - loadedAt < REFRESH_MS[wanted])) { if (timer === null) schedule(); return; }
    if (timer !== null) d.clearTimeout(timer);
    timer = null;
    // The first reader does not wait, a list from before is due.
    if (loadedAt === -Infinity || d.visible()) void load(); else schedule();
  }
  async function load(): Promise<void> {
    const mine = ++request;
    loadedAt = d.now();
    const reply = await d.fetchList(pass).catch(() => null);
    if (mine !== request) return;
    const parsed = reply?.status === 200 ? parseWatchList(reply.body) : null;
    failures = parsed ? 0 : failures + 1;
    there = reply?.status !== 404;
    schedule();
    if (parsed) setList({ state: 'ready', running: parsed.running, matches: parsed.matches.map(m => ({ ...m, looks: inCourtColors(m.looks) })) });
    else if (reply?.status === 404) setList({ state: 'off', running: 0, matches: [] });
    // One lost request leaves a list that is still about right.
    else if (list.state !== 'ready' || failures > 1) setList({ state: 'failed' });
  }

  function start(id: string): void {
    close();
    const w: Watched = watched = { id, socket: null, player: null, looks: null, kind: null, viewers: 0, end: null, rematch: false, stoppedAt: null };
    const socket = w.socket = d.connect(id, pass);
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
        close(); list = { ...list, full: true }; loadedAt = -Infinity;
        d.showList();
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
    get list() { return list; },
    get match() {
      const w = watched;
      if (!w) return null;
      const m = w.player?.match, score = w.player?.doc?.rules.setsMode === 1 ? m?.score : m?.sets;
      return { phase: phase(w), looks: w.looks, kind: w.kind, viewers: w.viewers, score: score ?? [0, 0], winner: w.player?.winner ?? null, rematch: w.rematch };
    },
    want(screen) {
      if (screen !== wanted) {
        wanted = screen;
        if (timer !== null) d.clearTimeout(timer);
        timer = null;
        if (screen !== 'list') list = { ...list, full: false };
        if (screen === 'strip' && list.offered !== there) setList({ offered: there });
      }
      refresh();
    },
    refresh,
    identify(next) {
      if (next === pass) return;
      pass = next; loadedAt = -Infinity;
      if (next === null) {
        // Neither the list on screen nor an answer on its way may show what only a friend may see.
        request++;
        const open = list.matches.filter(m => m.kind !== 'private'), gone = list.matches.length - open.length;
        if (gone) setList({ running: list.running - gone, matches: open });
      } else if (wanted === 'home') return;   // the menu needs only whether there is a list; the next screen loads it
      if (!wanted) return;
      if (timer !== null) d.clearTimeout(timer);
      due();
    },
    retry() { setList({ state: 'loading' }); void load(); },
    open(id) { list = { ...list, full: false }; d.showMatch(() => { start(id); }); },
    noPlace() { setList({ full: true }); },
    again() { if (watched) start(watched.id); },
    close,
  };
}
