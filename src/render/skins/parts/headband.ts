import { tintFill } from '../../gold';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { hatTransform } from './hat';

/** Short tie ends at the back: medium swing. */
const STRENGTH = 1;
const FILL = '#ff3b6b', EDGE = '#a81e45';

/** Headband at the crown, follows the curve of the head; knot at the back via `PartFrame.facing` (−x on side 0, +x on side 1). */
export const headband: SkinPart = {
  id: 'headband',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    ctx.save(); hatTransform(ctx, f, true);
    const fill = tintFill(ctx, f.tint, FILL, [-34, 3, 22, 17]);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 2;
    // knot
    // The tie ends swing behind the knot at (-22, 12); the band stays put.
    const p = swingPath(ctx, f, [-22, 8], [-24, 15], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-22, 12); p.lineTo(-34, 7); p.lineTo(-32, 17); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // band
    ctx.beginPath(); ctx.moveTo(-22, 9); ctx.quadraticCurveTo(0, 3, 22, 9);
    ctx.lineTo(22, 15); ctx.quadraticCurveTo(0, 9, -22, 15); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
