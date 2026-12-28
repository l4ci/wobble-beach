import type { ScreenId } from '../config/screens';
import type { FpsInfo } from '../game/loop';
import { loadLateTexts } from '../i18n';
import { KEYS } from '../storage/keys';
import type { PerfMonitor, PerfPorts } from './perf-monitor';

/** Screens inside the menu container that may show the performance overlay; every other one has a back button in the corner. */
const FPS_SCREENS: readonly (ScreenId | null)[] = ['m-step1', 'm-pause', 'm-replay-viewer', 'm-watch-view'] as const;

/** The overlay belongs to a running match (menu closed) and to the main menu, pause card and replay viewer. */
export function fpsOverlayVisible(menuOpen: boolean, screen: ScreenId | null): boolean {
  return !menuOpen || FPS_SCREENS.includes(screen);
}

/** The main menu has its logo at the top centre, and in the live view the LIVE mark reaches it: there the line stands at the left, under the top row (#3068). */
export function fpsOverlayCorner(menuOpen: boolean, screen: ScreenId | null): boolean {
  return menuOpen && (screen === 'm-step1' || screen === 'm-watch-view');
}

const RETRY_MS = 10_000;
const loadMonitor = (d: PerfPorts): Promise<PerfMonitor> =>
  Promise.all([import('./perf-monitor'), import('../ui/screens/perf-overlay'), loadLateTexts()]).then(([m, ui]) => m.createPerfMonitor(d, ui, document.body));

/**
 * The switch "Performance overlay" (#2967; stored as `fx.fps`). Everything it does loads the first time it is on; off, this asks one
 * flag per frame, and the history of the last match goes from the device.
 */
export function createPerfOverlay(d: PerfPorts, load = loadMonitor) {
  let monitor: PerfMonitor | null = null, failedAt: number | null = null, loading = false, on: boolean | null = null;
  return {
    frame(info: FpsInfo, now = performance.now()): void {
      if (!d.app.session.fx.fps) {
        if (on !== false) { on = false; try { d.kv.remove(KEYS.perfHistory); } catch { /* blocked site storage holds nothing */ } monitor?.off(); }
        return;
      }
      on = true;
      if (monitor) monitor.frame(info, now);
      else if (!loading && (failedAt === null || now - failedAt >= RETRY_MS)) {
        loading = true;
        load(d).then(m => { monitor = m; }, () => { failedAt = now; }).finally(() => { loading = false; });
      }
    },
    /** A screen's place for the way to the last match; it stays hidden without one. */
    entry(host: HTMLElement): void { monitor?.entry(host); },
  };
}
