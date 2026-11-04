import { H, W } from '../config/constants';

export interface View { s: number; ox: number; oy: number; x0: number; y0: number; x1: number; y1: number; dpr: number }
/** Kamera-Daten (Fokus in Welt, Zoom, Bildschirm-Anker als Anteil 0..1); strukturgleich zu `game/camera` (render importiert kein game). */
export interface CameraView { x: number; y: number; zoom: number; ax: number; ay: number }

// Sichtbereich in Weltkoordinaten: das 800x600-Feld wird eingepasst, der Rest mit Szene aufgefüllt
export const view: View = { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: W, y1: H, dpr: 1 };
/** Letterbox-Fit ohne Kamera (aus `resize`); `view` ist Fit mal Kamera. */
const fit = { ...view, vw: W, vh: H };

/** Setzt den Letterbox-Fit für einen Viewport und übernimmt ihn unverändert in `view` (Zoom 1). */
export function setFit(vw: number, vh: number, dpr: number): void {
  const s = Math.min(vw / W, vh / H), ox = (vw - W * s) / 2, oy = (vh - H * s) / 2;
  Object.assign(fit, { s, ox, oy, dpr, vw, vh, x0: -ox / s, x1: (vw - ox) / s, y0: -oy / s, y1: (vh - oy) / s });
  Object.assign(view, { s, ox, oy, dpr, x0: fit.x0, x1: fit.x1, y0: fit.y0, y1: fit.y1 });
}

/** Effektive Transformation = Fit mal Zoom um den Fokus. Bei Zoom 1 ist sie der Fit, unabhängig von Fokus und Anker. */
export function applyCamera(cam: CameraView): void {
  if (cam.zoom === 1) { Object.assign(view, { s: fit.s, ox: fit.ox, oy: fit.oy, dpr: fit.dpr, x0: fit.x0, x1: fit.x1, y0: fit.y0, y1: fit.y1 }); return; }
  const s = fit.s * cam.zoom, ox = cam.ax * fit.vw - s * cam.x, oy = cam.ay * fit.vh - s * cam.y;
  Object.assign(view, { s, ox, oy, dpr: fit.dpr, x0: -ox / s, x1: (fit.vw - ox) / s, y0: -oy / s, y1: (fit.vh - oy) / s });
}

/** Bildschirm-Anker (Anteil 0..1), an dem ein Weltpunkt bei Zoom 1 liegt: Startwert eines Tweens, damit die Figur nicht springt. */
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
