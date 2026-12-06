import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FUR = '#f6f4ef', FUR_EDGE = '#5c5a60', BLACK = '#26242a', SHINE = '#ffffff';

/**
 * Panda hood in three-quarter view: white hood tight on the crown and head sides, lower at the back, with round black
 * ears; the small panda face and the larger ear sit at the front (+x on side 0, −x on side 1 via `PartFrame.facing`).
 * The face stays clear.
 */
export const pandahood: SkinPart = {
  id: 'pandahood',
  anchor: 'head-top', swatch: FUR,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    ctx.translate(0, 4);
    // Ears behind the dome: [x, y, radius]
    for (const [x, y, r] of [[-14, -9, 6], [15, -10, 6.8]] as const) {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      fillStroke(ctx, BLACK, BLACK);
    }
    // Hood: dome tight on the head, low at the back, face opening above the forehead at the front
    ctx.beginPath(); ctx.moveTo(-24, 14);
    ctx.bezierCurveTo(-28, -6, -12, -13, 3, -13);
    ctx.bezierCurveTo(18, -13, 27, -4, 26, 8);
    ctx.quadraticCurveTo(10, 3, -6, 8);
    ctx.quadraticCurveTo(-14, 14, -24, 14); ctx.closePath();
    fillStroke(ctx, FUR, FUR_EDGE);
    // Hem of the face opening
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(24.5, 4.5); ctx.quadraticCurveTo(10, 0, -4, 5); ctx.stroke();
    // Eye patches, eyes, nose: the panda face shifted forward, the rear eye foreshortened
    ctx.fillStyle = BLACK;
    for (const [x, side, k] of [[4.5, -1, 0.8], [17, 1, 1]] as const) {
      ctx.save(); ctx.translate(x, -6); ctx.rotate(side * 0.5);
      ctx.beginPath(); ctx.ellipse(0, 0, 3.7 * k, 5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = SHINE; ctx.beginPath(); ctx.arc(x + 0.6, -7, 1.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = BLACK;
    }
    ctx.beginPath(); ctx.ellipse(12, -1.5, 2.2, 1.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
