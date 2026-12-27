import { H, VIEW_ZOOM_MIN, VIEW_ZOOM_MIN_COURT_PX, W } from '../config/constants';

export interface View { s: number; ox: number; oy: number; x0: number; y0: number; x1: number; y1: number; dpr: number }
// Portrait: the court is only screen-wide → scale in-game text up to match
export function uiK(view: Pick<View, 's'>): number { return Math.min(2, Math.max(1, 0.9 / view.s)); }
/** World units of `view` onto the canvas bitmap (CSS px times DPR). */
export function setViewTransform(ctx: CanvasRenderingContext2D, view: View): void {
  ctx.setTransform(view.dpr * view.s, 0, 0, view.dpr * view.s, view.ox * view.dpr, view.oy * view.dpr);
}
/** Camera data (focus in world, zoom, screen anchor as a fraction 0..1); same shape as `game/camera` (render imports no game). */
export interface CameraView { x: number; y: number; zoom: number; ax: number; ay: number }

// Visible area in world coordinates: the 800x600 court is fitted, the rest filled with scene
export const view: View = { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: W, y1: H, dpr: 1 };
/** Letterbox fit without camera (from `resize`); `view` is fit times court zoom times camera. */
const fit = { ...view, vw: W, vh: H };
/** The letterbox fit alone, no court zoom and no camera: DOM overlays that keep clear of the HUD stay put while the camera zooms (#1719). */
export const fitView: Readonly<View> = fit;
/** `view` without the court zoom, for screen-anchored overlays (score, names, announcements): same size and place at every court zoom. */
export const hudView: View = { ...view };
/** Requested in-game zoom-out (#1559), 1 = Default; the effective value follows the current window (`effectiveCourtZoom`). */
let courtZoom = 1;

/** Lowest court zoom this fit allows: the court stays `VIEW_ZOOM_MIN_COURT_PX` wide and `VIEW_ZOOM_MIN` of Default; 1 = no range. */
export function courtZoomFloor(fitScale: number): number {
  return Math.min(1, Math.max(VIEW_ZOOM_MIN, VIEW_ZOOM_MIN_COURT_PX / (fitScale * W)));
}
/** A stored zoom shown in this fit: never above Default, never below the floor; the stored value itself stays. */
export function effectiveCourtZoom(stored: number, fitScale: number): number {
  return Math.min(1, Math.max(stored, courtZoomFloor(fitScale)));
}
/** Floor of the current window, for the settings slider. */
export const currentCourtZoomFloor = (): number => courtZoomFloor(fit.s);
/** The court zoom the next `applyCamera` uses; menus pass 1, the match and the replay viewer the stored or the live slider value. */
export function setCourtZoom(zoom: number): void { courtZoom = zoom; }

/** Sets the letterbox fit for a viewport and copies it unchanged into `view` (zoom 1). */
export function setFit(vw: number, vh: number, dpr: number): void {
  const s = Math.min(vw / W, vh / H), ox = (vw - W * s) / 2, oy = (vh - H * s) / 2;
  Object.assign(fit, { s, ox, oy, dpr, vw, vh, x0: -ox / s, x1: (vw - ox) / s, y0: -oy / s, y1: (vh - oy) / s });
  Object.assign(view, { s, ox, oy, dpr, x0: fit.x0, x1: fit.x1, y0: fit.y0, y1: fit.y1 });
  Object.assign(hudView, view);
}

/** Fit times `court` times the camera zoom around its focus, written into `out`. The court zoom shrinks around the court centre, which the fit puts in the window centre. */
function transform(out: View, cam: CameraView, court: number): void {
  // The identity camera (the match view) is the fit itself; any other camera keeps its focus on its anchor, also at zoom 1 (#1687).
  const identity = cam.zoom === 1 && cam.x === W / 2 && cam.y === H / 2 && cam.ax === 0.5 && cam.ay === 0.5;
  if (identity && court === 1) { Object.assign(out, { s: fit.s, ox: fit.ox, oy: fit.oy, dpr: fit.dpr, x0: fit.x0, x1: fit.x1, y0: fit.y0, y1: fit.y1 }); return; }
  const s = fit.s * court * cam.zoom;
  const ox = cam.ax * fit.vw - s * cam.x;
  const oy = cam.ay * fit.vh - s * cam.y;
  Object.assign(out, { s, ox, oy, dpr: fit.dpr, x0: -ox / s, x1: (fit.vw - ox) / s, y0: -oy / s, y1: (fit.vh - oy) / s });
}
/** Effective transform = fit times court zoom times camera zoom around the focus. For the identity camera it is the fit. `hudView` is the same without court zoom. */
export function applyCamera(cam: CameraView): void {
  const court = effectiveCourtZoom(courtZoom, fit.s);
  transform(view, cam, court);
  if (court === 1) Object.assign(hudView, view); else transform(hudView, cam, 1);
}

/** Screen anchor (fraction 0..1) where a world point lies at zoom 1: start value of a tween, so the figure does not jump. */
export function naturalAnchor(x: number, y: number): { ax: number; ay: number } {
  return { ax: (fit.ox + fit.s * x) / fit.vw, ay: (fit.oy + fit.s * y) / fit.vh };
}

/** Visible CSS-pixel bounds; scale is already included in VisualViewport dimensions. */
export interface ViewportMetrics { width: number; height: number; left: number; top: number; dpr: number }

export function readViewportMetrics(): ViewportMetrics | null {
  const visible = typeof visualViewport === 'undefined' ? null : visualViewport;
  const width = visible?.width ?? innerWidth, height = visible?.height ?? innerHeight;
  const left = visible?.offsetLeft ?? 0, top = visible?.offsetTop ?? 0;
  const ratio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  if (![width, height, left, top, ratio].every(Number.isFinite) || width <= 0 || height <= 0 || ratio <= 0) return null;
  return { width, height, left, top, dpr: Math.min(2, ratio) };
}

/** Client coordinates become app-local CSS pixels through the canvas's actual position. */
export function clientToCanvas(canvas: HTMLCanvasElement, clientX: number, clientY: number): { x: number; y: number; width: number; height: number } {
  const rect = canvas.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top, width: rect.width, height: rect.height };
}

export function resize(canvas: HTMLCanvasElement): void {
  const viewport = readViewportMetrics();
  if (!viewport) return;
  const { width: vw, height: vh, dpr } = viewport;
  const width = Math.round(vw * dpr), height = Math.round(vh * dpr);
  // Assigning even an unchanged bitmap dimension clears the painted frame and context state.
  const changed = canvas.width !== width || canvas.height !== height || fit.vw !== vw || fit.vh !== vh || fit.dpr !== dpr;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
  if (changed) setFit(vw, vh, dpr);
}
