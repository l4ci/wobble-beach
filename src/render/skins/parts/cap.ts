import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { hatTransform } from './hat';

const FILL = '#2f8cff', EDGE = '#143f85';

/** Cap on the crown of the head; the visor points toward the net via `PartFrame.facing` (+x on side 0, −x on side 1). */
export const cap: SkinPart = {
  id: 'cap',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    ctx.save(); hatTransform(ctx, f, true);
    const fill = tintFill(ctx, f.tint, FILL, [-21, -11, 44, 12]);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 2.2;
    // visor
    ctx.beginPath(); ctx.moveTo(10, 5); ctx.quadraticCurveTo(30, 0, 44, 11); ctx.quadraticCurveTo(26, 12, 10, 9); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // crown
    ctx.beginPath(); ctx.moveTo(-21, 9); ctx.bezierCurveTo(-21, -9, -2, -11, 9, -11); ctx.bezierCurveTo(22, -11, 27, -2, 27, 7);
    ctx.quadraticCurveTo(3, 3, -21, 9); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // button
    ctx.fillStyle = edge; ctx.beginPath(); ctx.arc(9, -11, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
