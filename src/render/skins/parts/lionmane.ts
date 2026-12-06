import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Warm golden brown as the base colour instead of `HAIR_BASE` (spec #1273); variants bring their hair colour via `tint`. */
export const LIONMANE_BASE = { fill: '#b9782a', edge: '#5e3a10' } as const;
const FILL = LIONMANE_BASE.fill, EDGE = LIONMANE_BASE.edge;

/** Mane disc behind the head (own part hull in `fit.ts`): centre, radii of the tuft tips, share of the tuft roots, number of tufts. */
const CX = 0, CY = 14, RX = 39, RY = 28.5, ROOT = 0.8, TUFTS = 18;

/** Superellipse instead of an ellipse: the mane stays wide down below the cheeks, where the body would otherwise cover it. */
const se = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.62;
const pt = (a: number, k: number): [number, number] => [CX + RX * k * se(Math.cos(a)), CY + RY * k * se(Math.sin(a))];

/**
 * Big lion mane: a round, shaggy disc behind the head frames it all round over the crown and sides down below
 * the cheeks; the tuft tips swing slightly back (−x). At the front shaggy bangs lie on the crown and
 * end above the forehead. The disc lies behind body and face, the eyes stay clear; both parts follow
 * the view direction (`facing`) and the stretched head via `beginHat`.
 */
export const lionmane: SkinPart = {
  id: 'lionmane',
  anchor: 'hair', swatch: LIONMANE_BASE.fill,
  drawBehind(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const step = (Math.PI * 2) / TUFTS;
    ctx.beginPath(); ctx.moveTo(...pt(0, ROOT));
    for (let i = 0; i < TUFTS; i++) {
      const a = step * i;
      ctx.quadraticCurveTo(...pt(a + step * 0.15, 1.04), ...pt(a - step * 0.3 + step, 1)); // tufts outward, tip pointing back
      ctx.quadraticCurveTo(...pt(a + step * 0.85, 0.9), ...pt(a + step, ROOT));
    }
    ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2;                       // shaggy strands: strokes from inside out
    ctx.beginPath();
    for (let i = 0; i < TUFTS; i++) {
      const a = step * (i + 0.5);
      ctx.moveTo(...pt(a, 0.8)); ctx.lineTo(...pt(a - step * 0.12, 0.93));
    }
    ctx.stroke();
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    // bangs: follow the crown, lower edge in shaggy strands above the forehead
    ctx.beginPath(); ctx.moveTo(-21, 14);
    ctx.quadraticCurveTo(-25, -9, 0, -9); ctx.quadraticCurveTo(21, -9, 20, 9);
    ctx.quadraticCurveTo(18, 7, 16, 11); ctx.quadraticCurveTo(13, 5, 9, 9);
    ctx.quadraticCurveTo(6, 3, 2, 8); ctx.quadraticCurveTo(-2, 3, -6, 9);
    ctx.quadraticCurveTo(-9, 5, -13, 12); ctx.quadraticCurveTo(-16, 7, -21, 14);
    ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const [x, y] of [[-14, 0], [-6, -3], [3, -3], [11, 0]] as const) { ctx.moveTo(x, y); ctx.lineTo(x - 1.5, y + 4); }
    ctx.stroke();
    ctx.restore();
  },
};
