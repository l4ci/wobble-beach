import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';
import { beginHat, fillStroke } from './hat';

const FILL = '#f4f1e8', EDGE = '#5d6875', TRIM = '#2fa36b';

/**
 * Tennis visor in three-quarter view: a curved headband from one side of the head to the other, open at the top, and at the front
 * (+x on side 0, −x on side 1 via `PartFrame.facing`) a wide brim that curves down above the eyes, with coloured piping along its front rim.
 */
export const visor: SkinPart = {
  id: 'visor',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-22, -3, 66, 18]);
    // Brim, behind the band: seen from above, it leaves the forehead and drops toward a round front
    const brim = (): void => {
      ctx.beginPath(); ctx.moveTo(-6, 9); ctx.lineTo(20, 0); ctx.bezierCurveTo(33, -0.5, 43, 5, 44, 12);
      ctx.bezierCurveTo(44.2, 16, 40, 16.6, 36, 15.4); ctx.bezierCurveTo(24, 12, 10, 13.8, -6, 9); ctx.closePath();
    };
    brim(); fillStroke(ctx, fill, edge);
    // Coloured piping along the front rim
    ctx.save(); brim(); ctx.clip();
    ctx.beginPath(); ctx.moveTo(43, 9); ctx.bezierCurveTo(43.6, 14.6, 40, 15.2, 36, 14); ctx.bezierCurveTo(24, 10.6, 10, 12.4, -6, 7.6);
    ctx.strokeStyle = TRIM; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    // Headband: both ends sit on the head outline and the band bows down across the forehead
    const at = (y: number, halfWidth: number) => facingEdges(edgesAt(f, y, halfWidth), f.facing);
    const top = at(0, 19.5), low = at(7, 22.5);
    ctx.beginPath(); ctx.moveTo(top.left, 0); ctx.quadraticCurveTo(2, 4, top.right, -1.5); ctx.lineTo(low.right, 5);
    ctx.quadraticCurveTo(4, 12.5, low.left, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
