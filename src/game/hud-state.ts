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
/** Queues zoom text that shows `ticks` HUD ticks from now (as `showZoom`, passing). */
export function queueZoom(hud: HudState, text: string, color: string, ticks: number): void { hud.pendingZoom = { text, color, in: ticks }; }
export function showReason(hud: HudState, text: string): void { hud.reason = text; hud.reasonTimer = REASON_FRAMES; }
export function clearReason(hud: HudState): void { hud.reason = ''; hud.reasonTimer = 0; }
export function clearMessage(hud: HudState): void { hud.message = ''; hud.msgTimer = 0; }

/** One game tick: count timers down, advance the zoom text (hold at ZOOM_HOLD_T, else end after ZOOM_END_T), show queued text when due. */
export function tickHud(hud: HudState): void {
  if (hud.scoreFx && --hud.scoreFx.t <= 0) hud.scoreFx = null;
  if (hud.msgTimer > 0) hud.msgTimer--;
  if (hud.reasonTimer > 0) hud.reasonTimer--;
  const z = hud.zoomFx;
  if (z && !z.setAnnouncement) { z.t++; if (z.hold) z.t = Math.min(z.t, ZOOM_HOLD_T); else if (z.t > ZOOM_END_T) hud.zoomFx = null; }
  // After the advance: due text starts at t 0 like text a sim event shows in this tick.
  const p = hud.pendingZoom;
  if (p && --p.in <= 0) showZoom(hud, p.text, p.color);
}

/** Confirmed simulation progress also freezes the set entrance during pause/network holds. */
export function syncSetAnnouncement(hud: HudState, total: number, remaining: number): void {
  const z = hud.zoomFx;
  if (z?.setAnnouncement) z.t = Math.max(0, Math.min(SET_BREAK_ENTRANCE_TICKS, total - remaining));
}


/**
 * Confirmed simulation progress paces queued text (#2527): while the sim holds its point pause, the text is due when
 * that pause ends, so a network hold or catch-up ticks do not show it early or late. Other phases leave it to `tickHud`.
 */
export function syncPendingZoom(hud: HudState, phase: string, timer: number): void {
  if (hud.pendingZoom && phase === 'point') hud.pendingZoom.in = timer;
}
