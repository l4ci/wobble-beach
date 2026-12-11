import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { swingPath } from '../swing';
import { beginHat, fillStroke } from './hat';

/** Swing strength of the tail: a full, light tail (medium). */
const STRENGTH = 1;

/**
 * Ponytail in three-quarter view: the hair lies combed smoothly back on the head (strands run from the
 * forehead, +x, to the back); at the back of the head (−x) a hair tie holds the tail, which swings back and down
 * in an arc (facing side via `facing`). The eyes stay clear.
 */
export const ponytail: SkinPart = {
  id: 'ponytail',
  anchor: 'hair', swatch: HAIR_BASE.fill, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    // Tail: swings back from the tie at the back of the head, pointed at the bottom
    // bends below the tie (joints in the tail's axis), see #2302
    const p = swingPath(ctx, f, [-22, 4], [-27, 20], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-21, -1);
    p.bezierCurveTo(-32, -5, -35, 8, -33, 18);
    p.quadraticCurveTo(-32, 29, -26, 36);
    p.quadraticCurveTo(-23, 26, -21, 17);
    p.bezierCurveTo(-20, 11, -21, 8, -19, 6); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); p.moveTo(-25, 2); p.quadraticCurveTo(-30, 12, -28, 28); p.moveTo(-22, 6); p.quadraticCurveTo(-25, 14, -24, 24); ctx.stroke();
    // Smoothly combed-back hair cap
    ctx.beginPath(); ctx.moveTo(-22, 12);
    ctx.bezierCurveTo(-25, -4, -10, -9, 0, -8); ctx.bezierCurveTo(10, -9, 25, -4, 22, 9);
    ctx.quadraticCurveTo(12, 3, 0, 4); ctx.quadraticCurveTo(-14, 4, -22, 12); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.1;                                                     // comb lines to the back
    ctx.beginPath();
    ctx.moveTo(17, 1); ctx.quadraticCurveTo(0, -6, -16, -1);
    ctx.moveTo(14, 5); ctx.quadraticCurveTo(-2, -1, -17, 4);
    ctx.stroke();
    // Hair tie
    ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(-21, -2); ctx.lineTo(-20, 7); ctx.stroke();
    ctx.restore();
  },
};
