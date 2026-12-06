import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { hatTransform } from './hat';

const FILL = '#ff3b6b', EDGE = '#a81e45';

/** Headband at the crown, follows the curve of the head; knot at the back via `PartFrame.facing` (−x on side 0, +x on side 1). */
export const headband: SkinPart = {
  id: 'headband',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    ctx.save(); hatTransform(ctx, f, true);
    const fill = tintFill(ctx, f.tint, FILL, [-34, 3, 22, 17]);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 2;
    // knot
    ctx.beginPath(); ctx.moveTo(-22, 12); ctx.lineTo(-34, 7); ctx.lineTo(-32, 17); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // band
    ctx.beginPath(); ctx.moveTo(-22, 9); ctx.quadraticCurveTo(0, 3, 22, 9);
    ctx.lineTo(22, 15); ctx.quadraticCurveTo(0, 9, -22, 15); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
