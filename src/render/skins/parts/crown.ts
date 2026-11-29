import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#ffc83d', EDGE = '#a8741a';

/** Krone mit fünf Zacken; symmetrisch, spiegelt sich nicht mit der Blickrichtung. */
export const crown: SkinPart = {
  id: 'crown',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, false);
    const fill = tintFill(ctx, f.tint, FILL, [-25, -19, 25, 9]);
    ctx.beginPath(); ctx.moveTo(-21, 9); ctx.lineTo(-25, -14); ctx.lineTo(-12, -4); ctx.lineTo(-6, -19); ctx.lineTo(0, -5);
    ctx.lineTo(6, -19); ctx.lineTo(12, -4); ctx.lineTo(25, -14); ctx.lineTo(21, 9); ctx.quadraticCurveTo(0, 4, -21, 9); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Reif
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-22, 2); ctx.quadraticCurveTo(0, -3, 22, 2); ctx.stroke();
    // Edelsteine auf den Spitzen
    ctx.fillStyle = '#e63946'; ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    for (const [x, y] of [[-25, -14], [-6, -19], [6, -19], [25, -14]]) { ctx.beginPath(); ctx.arc(x, y, 2.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  },
};
