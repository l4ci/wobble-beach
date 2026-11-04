import { SET_BREAK_ENTRANCE_TICKS } from '../config/rules';

/** Eine Stelle für den HUD-Zustand: Typen, Timer-Schwellen und die Operationen darauf. Der Renderer liest nur. */
export interface ScoreFx { idx: number; t: number }
export interface ZoomFx { text: string; color: string; t: number; hold?: boolean; /** Spielername im Text: nur diese Zeile bekommt `color`, der Rest ist weiß. */ name?: string; setAnnouncement?: { name: string; setNumber: number } }
export interface HudState {
  message: string; msgTimer: number; reason: string; reasonTimer: number;
  scoreFx: ScoreFx | null; zoomFx: ZoomFx | null;
}

/** Frames, die die Punkt-Zahl pulsiert. */
export const SCORE_FX_FRAMES = 22;
/** Frames, die der Punktgrund sichtbar bleibt. */
export const REASON_FRAMES = 110;
/** Haltender Zoom-Text (Satz-/Spielende) friert hier ein. */
export const ZOOM_HOLD_T = 51;
/** Flüchtiger Zoom-Text verschwindet nach diesem Frame. */
export const ZOOM_END_T = 102;

export function createHud(): HudState {
  return { message: '', msgTimer: 0, reason: '', reasonTimer: 0, scoreFx: null, zoomFx: null };
}
export function showScoreFx(hud: HudState, idx: number): void { hud.scoreFx = { idx, t: SCORE_FX_FRAMES }; }
export function showZoom(hud: HudState, text: string, color: string, hold = false, name?: string): void {
  hud.zoomFx = hold ? { text, color, t: 0, hold: true } : { text, color, t: 0 };
  if (name !== undefined) hud.zoomFx.name = name;
}
export function clearZoom(hud: HudState): void { hud.zoomFx = null; }
export function showReason(hud: HudState, text: string): void { hud.reason = text; hud.reasonTimer = REASON_FRAMES; }
export function clearReason(hud: HudState): void { hud.reason = ''; hud.reasonTimer = 0; }
export function clearMessage(hud: HudState): void { hud.message = ''; hud.msgTimer = 0; }

/** Ein Spiel-Tick: Timer runterzählen, Zoom-Text vorrücken (halten bei ZOOM_HOLD_T, sonst enden nach ZOOM_END_T). */
export function tickHud(hud: HudState): void {
  if (hud.scoreFx && --hud.scoreFx.t <= 0) hud.scoreFx = null;
  if (hud.msgTimer > 0) hud.msgTimer--;
  if (hud.reasonTimer > 0) hud.reasonTimer--;
  const z = hud.zoomFx;
  if (z && !z.setAnnouncement) { z.t++; if (z.hold) z.t = Math.min(z.t, ZOOM_HOLD_T); else if (z.t > ZOOM_END_T) hud.zoomFx = null; }
}

/** Confirmed simulation progress also freezes the set entrance during pause/network holds. */
export function syncSetAnnouncement(hud: HudState, total: number, remaining: number): void {
  const z = hud.zoomFx;
  if (z?.setAnnouncement) z.t = Math.max(0, Math.min(SET_BREAK_ENTRANCE_TICKS, total - remaining));
}
