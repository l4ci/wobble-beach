import { GROUND, H, W } from '../config/constants';

/**
 * Kamera als reine Daten: Weltpunkt (x, y) liegt bei Zoom `zoom` auf dem Bildschirm-Anker (ax, ay) (Anteil 0..1 von
 * Breite/Höhe). Browserfrei; `render/view.ts` leitet daraus die Transformation ab, `app/` kopiert pro Frame.
 */
export interface Camera { x: number; y: number; zoom: number; ax: number; ay: number }
export interface CameraState { cur: Camera; from: Camera; to: Camera; t: number; dur: number }

const IDENTITY: Camera = { x: W / 2, y: H / 2, zoom: 1, ax: 0.5, ay: 0.5 };

/** The unzoomed match view. Zoom 1 alone does not say this: a home stage can fit the wobble at its natural size with its own anchor (#1687). */
export function isIdentity(c: Camera): boolean {
  return c.zoom === IDENTITY.zoom && c.x === IDENTITY.x && c.y === IDENTITY.y && c.ax === IDENTITY.ax && c.ay === IDENTITY.ay;
}

export function createCameraState(): CameraState {
  return { cur: { ...IDENTITY }, from: { ...IDENTITY }, to: { ...IDENTITY }, t: 0, dur: 0 };
}

/** Neues Ziel. Start ist `from` oder der aktuelle Ist-Wert; `durMs <= 0` springt sofort. */
export function setCameraTarget(st: CameraState, to: Camera, durMs: number, from: Camera = st.cur): void {
  st.from = { ...from }; st.to = { ...to }; st.t = 0; st.dur = durMs;
  st.cur = durMs > 0 ? { ...from } : { ...to };
}

const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Schreibt den Tween um `dtMs` fort (ease-out cubic); am Ende ist `cur` feldgenau `to`. */
export function stepCamera(st: CameraState, dtMs: number): void {
  if (st.t >= st.dur) return;
  st.t = Math.min(st.dur, st.t + dtMs);
  if (st.t >= st.dur) { st.cur = { ...st.to }; return; }
  const k = easeOut(st.t / st.dur), a = st.from, b = st.to;
  st.cur = { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), zoom: mix(a.zoom, b.zoom, k), ax: mix(a.ax, b.ax, k), ay: mix(a.ay, b.ay, k) };
}

/** One stable cosmetic envelope: resting ball, cape hem and tallest headwear. */
export type WardrobeFocus = 'head' | 'body';
export const WARDROBE_ZOOM = 3.3;
export const WARDROBE_TWEEN_MS = 350;
export const WARDROBE_HEAD_ABOVE_GROUND = 93;
export interface WardrobeViewport {
  width: number; height: number;
  scene: { left: number; top: number; right: number; bottom: number };
}

/** Fit the complete scene into measured free space; categories never change this target. */
export function wardrobeTarget(portrait: boolean, x: number, _y: number, _focus: WardrobeFocus = 'head', compact = portrait, layout?: WardrobeViewport): Camera {
  const width = layout?.width ?? (portrait ? 393 : compact ? 844 : 1280);
  const height = layout?.height ?? (portrait ? 851 : compact ? 390 : 800);
  const rect = layout?.scene ?? { left: 8, top: 84, right: portrait ? width - 8 : width * 0.57 - 12, bottom: portrait ? height * 0.48 : height - 8 };
  const fit = Math.min(width / W, height / H);
  const zoom = Math.min(WARDROBE_ZOOM, (rect.right - rect.left - 16) / (182 * fit), (rect.bottom - rect.top - 16) / (170 * fit));
  return { x: x - 35, y: GROUND - 73, zoom, ax: (rect.left + rect.right) / (2 * width), ay: (rect.top + rect.bottom) / (2 * height) };
}

/** Home (#1126): the player's wobble stands large in the middle of the free stage between logo and quick-play row. */
export const HOME_FIGURE = { halfWidth: 54, above: 158, below: 12, body: 110 } as const;
export const HOME_TWEEN_MS = 350;
/** The Lobby home shows the wobble in the middle of the field; the sim keeps its own position. */
export const HOME_BLOB_X = W / 2;
export interface HomeViewport {
  width: number; height: number;
  /** Free stage in CSS pixels of the canvas: below the logo, above the quick-play row. */
  stage: { left: number; top: number; right: number; bottom: number };
}

/**
 * The wobble stands on the bottom line of the stage and grows upward into it (#1687); it grows to at most 3/4 of the width
 * or half of the height so a tall phone does not crop it, and shrinks below its natural size when the stage is lower than that.
 */
export function homeTarget(x: number, layout: HomeViewport): Camera {
  const { width, height, stage } = layout;
  const fit = Math.min(width / W, height / H);
  const figureH = HOME_FIGURE.above + HOME_FIGURE.below, figureW = HOME_FIGURE.halfWidth * 2;
  const zoom = Math.min((stage.right - stage.left - 16) / (figureW * fit), (stage.bottom - stage.top - 8) / (figureH * fit),
    Math.min(0.75 * width, 0.5 * height) / (HOME_FIGURE.body * fit));
  return { x, y: GROUND + HOME_FIGURE.below, zoom, ax: (stage.left + stage.right) / (2 * width), ay: stage.bottom / height };
}

/** The screen transform a camera target gives on a canvas of this size: `render/view.applyCamera` for tests and the menu prop. */
export function cameraTransform(width: number, height: number, cam: Camera): { s: number; ox: number; oy: number } {
  const s = Math.min(width / W, height / H) * cam.zoom;
  return { s, ox: cam.ax * width - s * cam.x, oy: cam.ay * height - s * cam.y };
}

/** Ausrichtung hat sich geändert (Resize/Rotation) bei offener Umkleide: ohne Tween auf das Ziel der neuen Ausrichtung. */
export function retargetWardrobe(st: CameraState, portrait: boolean, x: number, y: number, focus: WardrobeFocus = 'head', compact = portrait, layout?: WardrobeViewport): void {
  const to = wardrobeTarget(portrait, x, y, focus, compact, layout);
  if (st.t < st.dur) st.to = to;   // laufender Tween (Öffnen/Zurück): nur das Ziel tauschen, Fortschritt bleibt
  else setCameraTarget(st, to, 0);
}

/** Harter Reset auf Zoom 1, ohne Tween: für jede Ansicht, die nicht Umkleide oder Hauptmenü ist, und für den Matchstart. */
export function resetCamera(st: CameraState): void {
  if (isIdentity(st.cur) && isIdentity(st.to)) return;   // Normalfall im Match: nichts allozieren
  setCameraTarget(st, { ...IDENTITY }, 0);
}
