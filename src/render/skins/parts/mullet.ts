import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { swingPath } from '../swing';
import { beginHat, fillStroke } from './hat';

/** Swing strength of the neck hair: short, thick hair that lies on the neck, so it moves less than a tail. */
const STRENGTH = 0.7;

/**
 * Mullet in three-quarter view: short at the front (+x, facing side via `facing`) with a stubbly fringe and a short sideburn;
 * at the back (−x) the hair falls long over the neck and ends in points. The eyes stay clear.
 */
export const mullet: SkinPart = {
  id: 'mullet',
  anchor: 'hair', swatch: HAIR_BASE.fill, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    // Long neck hair at the back: from the back of the head over the neck, ending in points
    const p = swingPath(ctx, f, [-21, 14], [-23, 26], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-14, 4);
    p.bezierCurveTo(-26, 4, -31, 16, -31, 26);
    p.lineTo(-32, 35); p.lineTo(-27, 31); p.lineTo(-24, 37); p.lineTo(-20, 32); p.lineTo(-15, 36);
    p.quadraticCurveTo(-13, 26, -12, 18); p.quadraticCurveTo(-11, 10, -14, 4); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); p.moveTo(-22, 12); p.quadraticCurveTo(-26, 22, -26, 31); p.moveTo(-17, 16); p.quadraticCurveTo(-19, 24, -19, 32); ctx.stroke();
    // Short sideburn at the front
    ctx.beginPath(); ctx.moveTo(18, 7); ctx.lineTo(16, 8); ctx.lineTo(19, 14); ctx.quadraticCurveTo(21, 14, 21, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Short cap on top, stubbly fringe at the front
    ctx.beginPath(); ctx.moveTo(-22, 12);
    ctx.bezierCurveTo(-25, -4, -10, -9, 0, -8); ctx.bezierCurveTo(10, -9, 21, -3, 19, 9);
    ctx.lineTo(17, 6); ctx.lineTo(15, 8); ctx.lineTo(12, 4); ctx.lineTo(9, 6); ctx.lineTo(6, 3); ctx.lineTo(3, 5);
    ctx.quadraticCurveTo(-10, 2, -22, 12); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
