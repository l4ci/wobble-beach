import type { HudState } from '../config/hud-state';
import { SET_BREAK_ENTRANCE_TICKS } from '../config/rules';

export type { HudState, PendingZoom, ScoreFx, ZoomFx } from '../config/hud-state';

/** One place for HUD state: timer thresholds and the operations on it (types in config/hud-state.ts). The renderer only reads. */

/** Frames the point number pulses. */
export const SCORE_FX_FRAMES = 22;
/** Frames the point reason stays visible. */
export const REASON_FRAMES = 110;
/** Holding zoom text (set/game end) freezes here. */
export const ZOOM_HOLD_T = 51;
/** Passing zoom text disappears after this frame. */
export const ZOOM_END_T = 102;

export function createHud(): HudState {
  return { message: '', msgTimer: 0, reason: '', reasonTimer: 0, scoreFx: null, zoomFx: null, pendingZoom: null };
}
export function showScoreFx(hud: HudState, idx: number): void { hud.scoreFx = { idx, t: SCORE_FX_FRAMES }; }
/** Any zoom text replaces a queued one: a later announcement must not cover it. */
export function showZoom(hud: HudState, text: string, color: string, hold = false, name?: string): void {
  hud.pendingZoom = null;
  hud.zoomFx = hold ? { text, color, t: 0, hold: true } : { text, color, t: 0 };
  if (name !== undefined) hud.zoomFx.name = name;
}
export function clearZoom(hud: HudState): void { hud.zoomFx = null; hud.pendingZoom = null; }
/** Zoom text on screen for `ticks` ticks only, and never over a live ball (`syncPendingZoom`). */
export function showTimedZoom(hud: HudState, text: string, color: string, ticks: number): void {
  showZoom(hud, text, color);
  hud.zoomFx!.end = ticks - 1;
}
/** Queues a `showTimedZoom` of `ticks` ticks, due `wait` HUD ticks from now. It takes the place of the point reason. */
export function queueZoom(hud: HudState, text: string, color: string, wait: number, ticks: number): void { hud.pendingZoom = { text, color, in: wait, end: ticks - 1 }; }
export function showReason(hud: HudState, text: string, ticks = REASON_FRAMES): void { hud.reason = text; hud.reasonTimer = ticks; }
export function clearReason(hud: HudState): void { hud.reason = ''; hud.reasonTimer = 0; }
export function clearMessage(hud: HudState): void { hud.message = ''; hud.msgTimer = 0; }

/** One game tick: count timers down, advance the zoom text (hold at ZOOM_HOLD_T, else end after its `end` or ZOOM_END_T), show queued text when due. True in the tick that shows it. */
export function tickHud(hud: HudState): boolean {
  if (hud.scoreFx && --hud.scoreFx.t <= 0) hud.scoreFx = null;
  if (hud.msgTimer > 0) hud.msgTimer--;
  if (hud.reasonTimer > 0) hud.reasonTimer--;
  const z = hud.zoomFx;
  if (z && !z.setAnnouncement) { z.t++; if (z.hold) z.t = Math.min(z.t, ZOOM_HOLD_T); else if (z.t > (z.end ?? ZOOM_END_T)) hud.zoomFx = null; }
  // After the advance: due text starts at t 0 like text a sim event shows in this tick.
  const p = hud.pendingZoom;
  if (!p || --p.in > 0) return false;
  clearReason(hud); showTimedZoom(hud, p.text, p.color, p.end + 1);
  return true;
}

/** Confirmed simulation progress also freezes the set entrance during pause/network holds. */
export function syncSetAnnouncement(hud: HudState, total: number, remaining: number): void {
  const z = hud.zoomFx;
  if (z?.setAnnouncement) z.t = Math.max(0, Math.min(SET_BREAK_ENTRANCE_TICKS, total - remaining));
}

/**
 * Confirmed simulation progress paces queued and timed text (#2527, #2685): both count back from the end of the point pause or
 * serve, so a network hold or catch-up ticks do not show the text early or leave it over the rally. A live ball ends it at once.
 */
export function syncPendingZoom(hud: HudState, phase: string, timer: number): void {
  const p = hud.pendingZoom, z = hud.zoomFx;
  if (p && phase === 'point') p.in = timer - (p.end + 1);
  else if (p && (phase === 'serve' || phase === 'play')) hud.pendingZoom = null;
  if (z?.end === undefined) return;
  if (phase === 'play') hud.zoomFx = null;
  else if (phase === 'point' || phase === 'serve') z.t = Math.max(z.t, z.end + 1 - timer);
}
