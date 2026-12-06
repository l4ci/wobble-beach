import type { PartFrame, SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f2f4f8', EDGE = '#8d97a8', FLUFF = '#d9dee8', BAND = '#e0475d', BAND_EDGE = '#8f2333';

/** Head circle in the hat frame (crown = origin) and position of the muffs at the sides of the head at eye level (own part hull in `fit.ts`). */
const HEAD_Y = 23, BAND_R = 24.5, BACK = { x: -22, y: 19, r: 7.6 }, FRONT = { x: 24, y: 18, r: 6.8 };

/** Fluffy muff: arc edge around (cx, cy) with radius r, light inner spot. */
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

/** Angle from which the band dips behind the head at the front (above the front eye). */
const FRONT_BEND = 2 * Math.PI - 0.6;

/** Band on the head outline between two angles around the head centre. */
function band(ctx: CanvasRenderingContext2D, a0: number, a1: number): void {
  ctx.lineWidth = 4.6; ctx.strokeStyle = BAND_EDGE;
  ctx.beginPath(); ctx.arc(0, HEAD_Y, BAND_R, a0, a1); ctx.stroke();
  ctx.lineWidth = 2.8; ctx.strokeStyle = BAND;
  ctx.beginPath(); ctx.arc(0, HEAD_Y, BAND_R, a0, a1); ctx.stroke();
}

/**
 * Winter earmuffs: a red band lies over the crown on the head outline, and at eye level on each side of the head sits
 * a fluffy white muff. Three-quarter view via `facing` (+x = front): the rear muff is fully visible on the
 * rear side of the head, the front one sits behind the head and only peeks over the front outline so the eyes stay
 * clear.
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
