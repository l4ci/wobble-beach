import { INK } from '../config/constants';
import type { View } from './view';
import type { LabelMetrics } from './hud-layout';
import { onLangChange } from '../i18n';

// Jelly-Schrift: Ink-Kontur (10 % der Schriftgröße, min. 2 px) + harter Schatten (6 %) – überall gleich stark
export function inkText(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, col: string | CanvasGradient | CanvasPattern): void {
  const size = parseFloat(ctx.font) || 16, lw = Math.max(2, size * 0.1), sh = Math.max(1.5, size * 0.06);
  ctx.lineJoin = 'round'; ctx.lineWidth = lw; ctx.strokeStyle = INK;
  ctx.strokeText(t, x, y + sh); ctx.fillStyle = INK; ctx.fillText(t, x, y + sh);
  ctx.strokeText(t, x, y); ctx.fillStyle = col; ctx.fillText(t, x, y);
}
// Hochformat: Feld ist nur Bildschirmbreite → Texte im Spiel entsprechend hochskalieren
export function uiK(view: View): number { return Math.min(2, Math.max(1, 0.9 / view.s)); }
/** Nominelle Höhe einer einzeiligen Beschriftung ab `y`; darunter steht die Hinweiszeile im HUD. */
export const LABEL_LINE_H = 17;
const LABEL_FONT = (size: number): string => `${size}px "Luckiest Guy", "Arial Black", Impact, sans-serif`;
interface LabelFit { size: number; lines: readonly string[]; h: number }
const FIT_CACHE_MAX = 64;
const fitCache = new Map<string, LabelFit>();
let fitHooks = false;
/** Verwirft alle gemerkten Einpassungen (Schrift nachgeladen, Sprache gewechselt). */
export function clearLabelFits(): void { fitCache.clear(); }
// Die Breite hängt von der geladenen Schrift ab (`Luckiest Guy` kann nach den ersten Frames eintreffen) und der Text von der Sprache.
function hookLabelFits(): void {
  if (fitHooks) return;
  fitHooks = true;
  onLangChange(clearLabelFits);
  if (typeof document !== 'undefined' && document.fonts) document.fonts.addEventListener('loadingdone', clearLabelFits);
}

/** Zeichnet den Namen eingepasst und liefert die belegte Höhe ab `y` (einzeilig `LABEL_LINE_H`, zweizeilig bis zum Fuß der zweiten Zeile).
 *  Die Einpassung wird je Text, Breite und Maße gemerkt; `measureText` läuft nur beim ersten Mal. */
export function drawFittedLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, m: LabelMetrics = { start: LABEL_LINE_H, min: 12, wrapStart: 15, wrapMin: 10, lineH: LABEL_LINE_H }): number {
  hookLabelFits();
  const col = ctx.fillStyle;
  const put = (t: string, px: number, py: number) => inkText(ctx, t, px, py, col);
  const key = `${maxW}|${m.start}|${m.min}|${m.wrapStart}|${m.wrapMin}|${m.lineH}|${text}`;
  let fit = fitCache.get(key);
  if (!fit) {
    if (fitCache.size >= FIT_CACHE_MAX) fitCache.clear();
    fit = measureLabel(ctx, text, maxW, m);
    fitCache.set(key, fit);
  }
  ctx.font = LABEL_FONT(fit.size);
  if (fit.lines.length === 1) put(fit.lines[0], x, y);
  else { put(fit.lines[0], x, y - 1); put(fit.lines[1], x, y + fit.size + 2); }
  return fit.h;
}

function measureLabel(ctx: CanvasRenderingContext2D, text: string, maxW: number, m: LabelMetrics): LabelFit {
  const fit = (t: string, size: number) => { ctx.font = LABEL_FONT(size); return ctx.measureText(t).width; };
  let size = m.start;
  while (size > m.min && fit(text, size) > maxW) size -= 0.5;
  if (fit(text, size) <= maxW) return { size, lines: [text], h: m.lineH };
  // zu lang: an der mittigsten Lücke umbrechen (ohne Lücke: hart teilen)
  const words = text.split(' ');
  let l1 = text, l2 = '';
  if (words.length > 1) {
    let best = Infinity;
    for (let k = 1; k < words.length; k++) { const a = words.slice(0, k).join(' '), b = words.slice(k).join(' '); const d = Math.abs(a.length - b.length); if (d < best) { best = d; l1 = a; l2 = b; } }
  } else { const h = Math.ceil(text.length / 2); l1 = text.slice(0, h) + '-'; l2 = text.slice(h); }
  size = m.wrapStart;
  while (size > m.wrapMin && Math.max(fit(l1, size), fit(l2, size)) > maxW) size -= 0.5;
  return { size, lines: [l1, l2], h: Math.max(m.lineH, 2 * size + 2) };
}
