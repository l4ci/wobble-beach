import type { LinkPath } from '../config/net';
import { isLive } from '../game/match-rules';
import type { FpsInfo } from '../game/loop';
import { createPerfRecorder, type PerfReading, type PerfRecorder } from '../game/perf-recorder';
import type { AppState } from '../game/state';
import { KEYS } from '../storage/keys';
import type { KeyValueStore } from '../storage/kv-repository';
import { decodePerfHistory, encodePerfHistory, type PerfHistory } from '../storage/perf-history';
import type { LinkScoreBox, LinkView } from '../ui/components/link-status';
import { linkRunning } from './online-link';

/** The link of the running online match, as `OnlineService` gives it. */
export interface PerfLink {
  /** The path in use now; null without a link. */
  linkPath(): Promise<LinkPath> | null;
  /** How long nothing came from the other side; 0 without a link. */
  silentMs(): number;
}
export interface PerfPorts {
  app: AppState;
  kv: KeyValueStore;
  link(): PerfLink | null;
  /** Whether this screen has room for the display (`fpsOverlayVisible`). */
  visible(): boolean;
  scoreBox(): LinkScoreBox | null;
}
type PerfUi = Pick<typeof import('../ui/screens/perf-overlay'), 'mountPerfOverlay' | 'createPerfEntry'>;

export interface PerfMonitor {
  /** After each frame, while the switch is on. */
  frame(info: FpsInfo, now: number): void;
  off(): void;
  entry(host: HTMLElement): void;
}

const READ_MS = 500;
/** The browser gives no event for a new path on every engine, so it is asked; far apart, since the answer is a whole report. */
const PATH_MS = 2000;
const UNKNOWN: LinkPath = { kind: 'unknown', transport: null };

/**
 * Performance overlay at work (#2967): reads the values of the match twice a second for the display, and keeps the history of the
 * online match that runs. It exists only once the switch was on, so a player without it pays for none of this.
 */
export function createPerfMonitor(d: PerfPorts, ui: PerfUi, root: HTMLElement): PerfMonitor {
  const { app } = d, S = app.session, o = S.online;
  /** The result stands: its panel covers the score, so the display has its corner for itself. */
  const over = (): boolean => S.match.phase === 'over' || (S.mode === 'online' && o.phase === 'ended');
  const overlay = ui.mountPerfOverlay(root, () => over() ? null : d.scoreBox());
  let on = true, history: PerfHistory | null = null;
  try { history = decodePerfHistory(d.kv.get(KEYS.perfHistory)); } catch { /* blocked site storage */ }
  const entry = ui.createPerfEntry(root, () => S.fx.fps ? history : null);
  let recorder: PerfRecorder | null = null, match = -1;
  let path = UNKNOWN, pathAt = -Infinity, asking = false, readAt = -Infinity, shown = '';

  /** The one reading of the match, for the history and the display. */
  let latest: PerfReading | null = null;

  const live = (): boolean => S.mode === 'online' && isLive(o.phase) && !!o.runner;
  function begin(now: number): void {
    entry.close(); latest = null;
    match = S.matchIdentity; path = UNKNOWN; pathAt = -Infinity;
    // The switch can come on in a running match: its time still counts from the first tick.
    recorder = createPerfRecorder(now - o.runner!.ticks * 1000 / 60);
  }
  function end(now: number): void {
    if (!recorder) return;
    history = recorder.finish(now); recorder = null;
    try { d.kv.set(KEYS.perfHistory, encodePerfHistory(history)); } catch { /* no room: this page still shows it */ }
  }
  function askPath(now: number): void {
    if (asking || now - pathAt < PATH_MS) return;
    pathAt = now;
    const answer = d.link()?.linkPath();
    if (!answer) return;
    asking = true;
    const asked = recorder;
    answer.then(p => { if (recorder === asked) path = p; }, () => {}).finally(() => { asking = false; });
  }
  function reading(): PerfReading {
    const stats = o.runner!.netStats();
    return {
      playing: o.phase === 'playing', linked: o.phase === 'playing' || o.phase === 'reconnecting', silentMs: d.link()?.silentMs() ?? 0,
      rttMs: stats.rttMs, jitterMs: stats.jitterMs, waitMs: stats.waitMs, path,
    };
  }

  function link(): LinkView {
    const { rttMs = null, jitterMs = null, waitMs = 0 } = latest ?? {};
    return { active: linkRunning(app), rttMs, jitterMs, waiting: false, waitMs, waitPhases: 0 };
  }

  return {
    frame({ fpsShown, frameMs, painted }, now) {
      on = true;
      const running = live();
      let fresh = false;
      if (recorder && (!running || match !== S.matchIdentity)) end(now);
      if (running) {
        if (!recorder) begin(now);
        askPath(now);
        if (painted) recorder!.frame(now, () => { fresh = true; return latest = reading(); });
      }
      const visible = d.visible();
      // A new screen, the result or a turned phone moves the display at once; the values alone wait for their turn.
      const state = [visible, over(), globalThis.innerWidth, globalThis.innerHeight].join();
      if (state === shown && !(running ? fresh : now - readAt >= READ_MS)) return;
      readAt = now; shown = state;
      overlay.render(visible ? { fps: fpsShown, frameMs, link: link(), path } : null);
    },
    off() {
      if (!on) return;
      on = false; shown = ''; recorder = null; history = null;
      overlay.render(null); entry.close();
    },
    entry: entry.draw,
  };
}
