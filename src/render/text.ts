import { INK } from '../config/constants';
import type { View } from './view';

// Jelly-Schrift: Ink-Kontur (10 % der Schriftgröße, min. 2 px) + harter Schatten (6 %) – überall gleich stark
export function inkText(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, col: string | CanvasGradient | CanvasPattern): void {
  const size = parseFloat(ctx.font) || 16, lw = Math.max(2, size * 0.1), sh = Math.max(1.5, size * 0.06);
  ctx.lineJoin = 'round'; ctx.lineWidth = lw; ctx.strokeStyle = INK;
  ctx.strokeText(t, x, y + sh); ctx.fillStyle = INK; ctx.fillText(t, x, y + sh);
  ctx.strokeText(t, x, y); ctx.fillStyle = col; ctx.fillText(t, x, y);
}
// Hochformat: Feld ist nur Bildschirmbreite → Texte im Spiel entsprechend hochskalieren
export function uiK(view: View): number { return Math.min(2, Math.max(1, 0.9 / view.s)); }
export function drawFittedLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number): void {
  const fit = (t: string, size: number) => { ctx.font = `${size}px "Luckiest Guy", "Arial Black", Impact, sans-serif`; return ctx.measureText(t).width; };
  const col = ctx.fillStyle;
  const put = (t: string, px: number, py: number) => inkText(ctx, t, px, py, col);
  let size = 17;
  while (size > 12 && fit(text, size) > maxW) size -= 0.5;
  if (fit(text, size) <= maxW) { put(text, x, y); return; }
  // zu lang: an der mittigsten Lücke umbrechen (ohne Lücke: hart teilen)
  const words = text.split(' ');
  let l1 = text, l2 = '';
  if (words.length > 1) {
    let best = Infinity;
    for (let k = 1; k < words.length; k++) { const a = words.slice(0, k).join(' '), b = words.slice(k).join(' '); const d = Math.abs(a.length - b.length); if (d < best) { best = d; l1 = a; l2 = b; } }
  } else { const h = Math.ceil(text.length / 2); l1 = text.slice(0, h) + '-'; l2 = text.slice(h); }
  size = 15;
  while (size > 10 && Math.max(fit(l1, size), fit(l2, size)) > maxW) size -= 0.5;
  put(l1, x, y - 1); put(l2, x, y + size + 2);
}
