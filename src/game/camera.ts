import { GROUND, H, W } from '../config/constants';

/**
 * Camera as plain data: world point (x, y) at zoom `zoom` sits on the screen anchor (ax, ay) (share 0..1 of
 * width/height). Browser-free; `render/view.ts` derives the transform from it, `app/` copies it per frame.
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

/** New target. The start is `from` or the current value; `durMs <= 0` jumps at once. */
export function setCameraTarget(st: CameraState, to: Camera, durMs: number, from: Camera = st.cur): void {
  st.from = { ...from }; st.to = { ...to }; st.t = 0; st.dur = durMs;
  st.cur = durMs > 0 ? { ...from } : { ...to };
}

const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Advances the tween by `dtMs` (ease-out cubic); at the end `cur` equals `to` field by field. */
export function stepCamera(st: CameraState, dtMs: number): void {
  if (st.t >= st.dur) return;
  st.t = Math.min(st.dur, st.t + dtMs);
  if (st.t >= st.dur) { st.cur = { ...st.to }; return; }
  const k = easeOut(st.t / st.dur), a = st.from, b = st.to;
  st.cur = { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), zoom: mix(a.zoom, b.zoom, k), ax: mix(a.ax, b.ax, k), ay: mix(a.ay, b.ay, k) };
}

/** One stable cosmetic envelope: resting ball, cape hem and tallest headwear. */
export const WARDROBE_ZOOM = 3.3;
export const WARDROBE_TWEEN_MS = 350;
export const WARDROBE_HEAD_ABOVE_GROUND = 93;
export interface WardrobeViewport {
  width: number; height: number;
  scene: { left: number; top: number; right: number; bottom: number };
}

/** Fit the complete scene into measured free space; categories never change this target. */
export function wardrobeTarget(portrait: boolean, x: number, compact = portrait, layout?: WardrobeViewport): Camera {
  const width = layout?.width ?? (portrait ? 393 : compact ? 844 : 1280);
  const height = layout?.height ?? (portrait ? 851 : compact ? 390 : 800);
  const rect = layout?.scene ?? { left: 8, top: 84, right: portrait ? width - 8 : width * 0.57 - 12, bottom: portrait ? height * 0.48 : height - 8 };
  const fit = Math.min(width / W, height / H);
  const zoom = Math.min(WARDROBE_ZOOM, (rect.right - rect.left - 16) / (182 * fit), (rect.bottom - rect.top - 16) / (170 * fit));
  return { x: x - 35, y: GROUND - 73, zoom, ax: (rect.left + rect.right) / (2 * width), ay: (rect.top + rect.bottom) / (2 * height) };
}

/** Home (#1126): the player's wobble stands large in the middle of the free stage between the logo and the row with the event and Again. */
// `reach`: how far the widest worn part draws to a side (sombrero, sheriff coat); what stands beside the wobble keeps off it (#3308).
// `hatTop`: how high the tallest worn part draws over the feet (parasol hat).
export const HOME_FIGURE = { halfWidth: 54, reach: 50, hatTop: 135, above: 158, below: 12, body: 110 } as const;
export const HOME_TWEEN_MS = 350;
/** The Lobby home shows the wobble in the middle of the field; the sim keeps its own position. */
export const HOME_BLOB_X = W / 2;
export interface HomeViewport {
  width: number; height: number;
  /** Free stage in CSS pixels of the canvas: below the logo, above the row with the event and Again. */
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

/** Orientation changed (resize/rotation) with the wardrobe open: jump to the new orientation's target without a tween. */
export function retargetWardrobe(st: CameraState, portrait: boolean, x: number, compact = portrait, layout?: WardrobeViewport): void {
  const to = wardrobeTarget(portrait, x, compact, layout);
  if (st.t < st.dur) st.to = to;   // running tween (open/back): swap only the target, progress stays
  else setCameraTarget(st, to, 0);
}

/** Hard reset to zoom 1, without a tween: for every view other than wardrobe or main menu, and for match start. */
export function resetCamera(st: CameraState): void {
  if (isIdentity(st.cur) && isIdentity(st.to)) return;   // usual case in a match: allocate nothing
  setCameraTarget(st, { ...IDENTITY }, 0);
}
