import type { PartFrame, SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f2f4f8', EDGE = '#8d97a8', FLUFF = '#d9dee8', BAND = '#e0475d', BAND_EDGE = '#8f2333';

/** Kopfkreis im Hutrahmen (Scheitel = Ursprung) und Lage der Muffs an den Kopfseiten auf Augenhöhe (eigene Teil-Hülle in `fit.ts`). */
const HEAD_Y = 23, BAND_R = 24.5, BACK = { x: -22, y: 19, r: 7.6 }, FRONT = { x: 24, y: 18, r: 6.8 };

/** Flauschiger Muff: Bogenrand um (cx, cy) mit Radius r, heller Innenfleck. */
function muff(ctx: CanvasRenderingContext2D, f: PartFrame, cx: number, cy: number, r: number): void {
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a0 = (k / 10) * Math.PI * 2, a1 = ((k + 1) / 10) * Math.PI * 2, am = (a0 + a1) / 2;
    if (k === 0) ctx.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r);
    ctx.quadraticCurveTo(cx + Math.cos(am) * r * 1.22, cy + Math.sin(am) * r * 1.22, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);
  }
  ctx.closePath();
  fillStroke(ctx, f.tint?.fill ?? FILL, f.tint?.edge ?? EDGE);
  ctx.fillStyle = FLUFF; ctx.beginPath(); ctx.arc(cx - r * 0.2, cy + r * 0.2, r * 0.45, 0, Math.PI * 2); ctx.fill();
}

/** Winkel, ab dem der Bügel vorne hinter den Kopf taucht (über dem vorderen Auge). */
const FRONT_BEND = 2 * Math.PI - 0.6;

/** Bügel auf der Kopfkontur zwischen zwei Winkeln um die Kopfmitte. */
function band(ctx: CanvasRenderingContext2D, a0: number, a1: number): void {
  ctx.lineWidth = 4.6; ctx.strokeStyle = BAND_EDGE;
  ctx.beginPath(); ctx.arc(0, HEAD_Y, BAND_R, a0, a1); ctx.stroke();
  ctx.lineWidth = 2.8; ctx.strokeStyle = BAND;
  ctx.beginPath(); ctx.arc(0, HEAD_Y, BAND_R, a0, a1); ctx.stroke();
}

/**
 * Ohrenschützer im Winter: roter Bügel liegt über dem Scheitel auf der Kopfkontur, an den Kopfseiten sitzt auf
 * Augenhöhe je ein flauschiger weißer Muff. Dreiviertelansicht über `facing` (+x = vorne): der hintere Muff liegt voll sichtbar an der
 * hinteren Kopfseite, der vordere sitzt hinter dem Kopf und schaut nur über die vordere Kontur, damit die Augen frei
 * bleiben.
 */
export const earmuffs: SkinPart = {
  id: 'earmuffs',
  anchor: 'head-top', swatch: FILL,
  drawBehind(ctx, f) {
    beginHat(ctx, f, true, 1.4);
    band(ctx, FRONT_BEND, Math.atan2(FRONT.y - HEAD_Y, FRONT.x) + 2 * Math.PI);
    muff(ctx, f, FRONT.x, FRONT.y, FRONT.r);
    ctx.restore();
  },
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.4);
    band(ctx, Math.atan2(BACK.y - HEAD_Y, BACK.x) + 2 * Math.PI, FRONT_BEND);
    muff(ctx, f, BACK.x, BACK.y, BACK.r);
    ctx.restore();
  },
};
