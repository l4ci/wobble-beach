import { H, W } from '../config/constants';

export interface View { s: number; ox: number; oy: number; x0: number; y0: number; x1: number; y1: number; dpr: number }

// Sichtbereich in Weltkoordinaten: das 800x600-Feld wird eingepasst, der Rest mit Szene aufgefüllt
export const view: View = { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: W, y1: H, dpr: 1 };

export function resize(canvas: HTMLCanvasElement): void {
  const vw = innerWidth, vh = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
  canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
  const s = Math.min(vw / W, vh / H);
  view.s = s; view.dpr = dpr;
  view.ox = (vw - W * s) / 2; view.oy = (vh - H * s) / 2;
  view.x0 = -view.ox / s; view.x1 = (vw - view.ox) / s;
  view.y0 = -view.oy / s; view.y1 = (vh - view.oy) / s;
}
