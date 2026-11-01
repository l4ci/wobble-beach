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

export function resize(canvas: HTMLCanvasElement): void {
  const vw = innerWidth, vh = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
  canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
  setFit(vw, vh, dpr);
}
