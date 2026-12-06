import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#d8322f', EDGE = '#6e1210', BAND = '#2a2630';

/**
 * Devil horns in three-quarter view: a narrow headband runs over the crown down to the sides of the head, the front
 * horn is offset toward the view direction (+x on side 0, −x on side 1 via `PartFrame.facing`), the rear one a bit
 * smaller. The eyes stay clear.
 */
export const devilhorns: SkinPart = {
  id: 'devilhorns',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const fill = tintFill(ctx, f.tint, FILL, [-24, -21, 24, 12]);
    // headband over the crown, low on the head at the sides
    ctx.strokeStyle = BAND; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    // horns on the band: [x, mirror, scale]; rear one first, then the front one
    for (const [x, side, k] of [[-9, -1, 0.85], [11, 1, 1]] as const) {
      ctx.save(); ctx.translate(x, 1); ctx.scale(side * k, k);
      // horn: narrow crescent, tip curved inward
      ctx.lineWidth = 1.6 / k; ctx.strokeStyle = edge;
      ctx.beginPath(); ctx.moveTo(-4.5, 1);
      ctx.bezierCurveTo(-2.5, -8, 2.5, -12, 0.5, -21);
      ctx.bezierCurveTo(7.5, -16, 9.5, -7, 4.5, 2);
      ctx.quadraticCurveTo(0, 0, -4.5, 1); ctx.closePath();
      fillStroke(ctx, fill, edge);
      // highlight stroke
      ctx.lineWidth = 1 / k;
      ctx.beginPath(); ctx.moveTo(1, -1); ctx.quadraticCurveTo(5.5, -8, 2.5, -16); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  },
};
