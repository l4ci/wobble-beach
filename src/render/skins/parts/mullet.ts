import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/**
 * Mullet in three-quarter view: short at the front (+x, facing side via `facing`) with a stubbly fringe and a short sideburn;
 * at the back (−x) the hair falls long over the neck and ends in points. The eyes stay clear.
 */
export const mullet: SkinPart = {
  id: 'mullet',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    // Long neck hair at the back: from the back of the head over the neck, ending in points
    ctx.beginPath(); ctx.moveTo(-14, 4);
    ctx.bezierCurveTo(-26, 4, -31, 16, -31, 26);
    ctx.lineTo(-32, 35); ctx.lineTo(-27, 31); ctx.lineTo(-24, 37); ctx.lineTo(-20, 32); ctx.lineTo(-15, 36);
    ctx.quadraticCurveTo(-13, 26, -12, 18); ctx.quadraticCurveTo(-11, 10, -14, 4); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.moveTo(-22, 12); ctx.quadraticCurveTo(-26, 22, -26, 31); ctx.moveTo(-17, 16); ctx.quadraticCurveTo(-19, 24, -19, 32); ctx.stroke();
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
