import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2a2630', EDGE = '#0d0b12', INNER = '#f39ab8', INNER_EDGE = '#a8506c';

/**
 * Cat ears in three-quarter view: a headband runs over the crown down to the sides of the head; the front ear is
 * offset toward the facing side (+x on side 0, −x on side 1 via `PartFrame.facing`), the rear one a bit smaller.
 * Pink insides; the eyes stay clear.
 */
export const catears: SkinPart = {
  id: 'catears',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const fill = tintFill(ctx, f.tint, FILL, [-24, -22, 24, 12]);
    // headband over the crown, low on the head at the sides
    ctx.strokeStyle = fill; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    // ears on the band: [x, mirror, scale]; rear one first, then the front one
    for (const [x, side, k] of [[-8, -1, 0.85], [10, 1, 1]] as const) {
      ctx.save(); ctx.translate(x, 1); ctx.scale(side * k, k);
      // ear
      ctx.lineWidth = 1.6 / k;
      ctx.beginPath(); ctx.moveTo(-8, 1);
      ctx.quadraticCurveTo(-4, -13, 3, -22);
      ctx.quadraticCurveTo(7, -11, 8, 3);
      ctx.quadraticCurveTo(0, -1, -8, 1); ctx.closePath();
      fillStroke(ctx, fill, edge);
      // inside
      ctx.lineWidth = 1 / k;
      ctx.beginPath(); ctx.moveTo(-4, -0.5);
      ctx.quadraticCurveTo(-1, -10, 2.5, -15);
      ctx.quadraticCurveTo(4.5, -7, 4.5, 0.5);
      ctx.quadraticCurveTo(0, -1.5, -4, -0.5); ctx.closePath();
      fillStroke(ctx, INNER, INNER_EDGE);
      ctx.restore();
    }
    ctx.restore();
  },
};
