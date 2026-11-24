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
interface LabelFit { size: number; lines: readonly string[]; widths: readonly number[]; h: number }
/**
 * Drawn mark in front of the first line (flag, robot). `w`/`h` are its size in em of the fitted font; `gap` the space to the text.
 * `image` null (not decoded yet or failed) keeps the space, so the text never jumps when the drawing arrives.
 */
export interface LabelMark { image: CanvasImageSource | null; w: number; h: number; gap: number; outline?: boolean }
const DEFAULT_LABEL: LabelMetrics = { start: LABEL_LINE_H, min: 12, wrapStart: 15, wrapMin: 10, lineH: LABEL_LINE_H };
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
export function drawFittedLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, m: LabelMetrics = DEFAULT_LABEL, mark?: LabelMark): number {
  const col = ctx.fillStyle;
  const put = (t: string, px: number, py: number) => inkText(ctx, t, px, py, col);
  const lead = mark ? mark.w + mark.gap : 0;
  const fit = fitLabel(ctx, text, maxW, m, lead);
  ctx.font = LABEL_FONT(fit.size);
  const first = fit.lines.length === 1 ? y : y - 1;
  // The mark leads the first line; the pair stays centred on x as the old emoji-prefixed text did.
  const shift = lead * fit.size / 2;
  put(fit.lines[0], x + shift, first);
  if (fit.lines.length > 1) put(fit.lines[1], x, y + fit.size + 2);
  if (mark?.image) drawLabelMark(ctx, mark, fit.size, x - (fit.widths[0] + lead * fit.size) / 2, first);
  return fit.h;
}

/** Height the label would take, without drawing it: the HUD keeps a held label's room, so nothing below it moves (#1460). */
export function fittedLabelHeight(ctx: CanvasRenderingContext2D, text: string, maxW: number, m: LabelMetrics = DEFAULT_LABEL, mark?: LabelMark): number {
  return fitLabel(ctx, text, maxW, m, mark ? mark.w + mark.gap : 0).h;
}

function fitLabel(ctx: CanvasRenderingContext2D, text: string, maxW: number, m: LabelMetrics, lead: number): LabelFit {
  hookLabelFits();
  const key = `${maxW}|${m.start}|${m.min}|${m.wrapStart}|${m.wrapMin}|${m.lineH}|${lead}|${text}`;
  let fit = fitCache.get(key);
  if (!fit) {
    if (fitCache.size >= FIT_CACHE_MAX) fitCache.clear();
    fit = measureLabel(ctx, text, maxW, m, lead);
    fitCache.set(key, fit);
  }
  return fit;
}

function drawLabelMark(ctx: CanvasRenderingContext2D, mark: LabelMark, size: number, left: number, top: number): void {
  const w = mark.w * size, h = mark.h * size, my = top + (size - h) / 2;
  if (mark.outline) { const col = ctx.fillStyle; ctx.fillStyle = INK; ctx.fillRect(left - 1, my - 1, w + 2, h + 2); ctx.fillStyle = col; }
  ctx.drawImage(mark.image!, left, my, w, h);
}

function measureLabel(ctx: CanvasRenderingContext2D, text: string, maxW: number, m: LabelMetrics, lead = 0): LabelFit {
  const fit = (t: string, size: number) => { ctx.font = LABEL_FONT(size); return ctx.measureText(t).width; };
  const first = (t: string, size: number) => fit(t, size) + lead * size;
  let size = m.start;
  while (size > m.min && first(text, size) > maxW) size -= 0.5;
  if (first(text, size) <= maxW) return { size, lines: [text], widths: [fit(text, size)], h: m.lineH };
  // zu lang: an der mittigsten Lücke umbrechen (ohne Lücke: hart teilen)
  const words = text.split(' ');
  let l1 = text, l2 = '';
  if (words.length > 1) {
    let best = Infinity;
    for (let k = 1; k < words.length; k++) { const a = words.slice(0, k).join(' '), b = words.slice(k).join(' '); const d = Math.abs(a.length - b.length); if (d < best) { best = d; l1 = a; l2 = b; } }
  } else { const h = Math.ceil(text.length / 2); l1 = text.slice(0, h) + '-'; l2 = text.slice(h); }
  size = m.wrapStart;
  while (size > m.wrapMin && Math.max(first(l1, size), fit(l2, size)) > maxW) size -= 0.5;
  return { size, lines: [l1, l2], widths: [fit(l1, size), fit(l2, size)], h: Math.max(m.lineH, 2 * size + 2) };
}
