import type { SkinPart } from '../types';
import { applyBeardFrame } from '../beard-frame';
import { swingPath } from '../swing';
/** Heavy fur mass, clipped to the body: only the lower beard sways a little (#2302). */
const STRENGTH = 0.5;
/** Full costume-white beard, independent of hair dye. The opening keeps expression
 * and moustache readable; broad scalloped fur hangs from the cheeks onto the chest. */
export const santabeard: SkinPart = {
  id: 'santabeard', anchor: 'mouth', swatch: '#fff8ee', clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBeardFrame(ctx, f);
    const opening = f.expression === 'cheer' || f.expression === 'jump' || f.expression === 'smash' ? 10 : 8;
    ctx.fillStyle = f.tint?.fill ?? '#fff8ee'; ctx.strokeStyle = f.tint?.edge ?? '#a7b4be';
    ctx.lineWidth = 1.2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // the beard below the cheeks bends from j1; the cheeks and the mouth opening stay fixed
    const p = swingPath(ctx, f, [0, 16], [0, 28], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-23, -6);
    p.bezierCurveTo(-28, -3, -28, 13, -21, 20);
    p.quadraticCurveTo(-23, 28, -12, 29); p.quadraticCurveTo(-8, 36, 0, 37);
    p.quadraticCurveTo(8, 36, 12, 29); p.quadraticCurveTo(23, 28, 21, 20);
    p.bezierCurveTo(28, 13, 28, -3, 23, -6);
    ctx.lineTo(12, -4); ctx.lineTo(10, opening);
    ctx.quadraticCurveTo(0, opening + 2, -10, opening); ctx.lineTo(-12, -4);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // A few soft fur folds describe volume without punching holes in the white mass.
    ctx.strokeStyle = f.tint ? f.tint.edge : '#d4dee5'; ctx.lineWidth = 1.1;
    ctx.beginPath(); p.moveTo(-19, 13); p.quadraticCurveTo(-19, 21, -14, 24);
    p.moveTo(19, 13); p.quadraticCurveTo(19, 21, 14, 24);
    p.moveTo(-8, 23); p.quadraticCurveTo(-6, 30, -3, 32);
    p.moveTo(8, 23); p.quadraticCurveTo(6, 30, 3, 32); ctx.stroke();
    ctx.restore();
  },
};
