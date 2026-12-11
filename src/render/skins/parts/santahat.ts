import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { hatTransform } from './hat';
/** Soft drooping tip: it flops with the movement (below medium, so the pompom does not fold far over the cap), the fur rim stays on the head. */
const STRENGTH = 0.8;
/** Soft drooping red cap; white fur stays white independently of hair dye. */
export const santahat: SkinPart = {
  id: 'santahat', anchor: 'head-top', swatch: '#dc3545', swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); hatTransform(ctx, f, true);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.6; ctx.strokeStyle = f.tint?.edge ?? '#942331'; ctx.fillStyle = f.tint?.fill ?? '#dc3545';
    // the drooping tip hangs from the crest; the cap's left side and right side (17,-9)-(23,4) stay fixed.
    // The tip's short end edge rides rigid with its outer corner (a split line would add path points).
    const p = swingPath(ctx, f, [11, -27], [27, -19], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-23, 4); p.bezierCurveTo(-22, -29, -3, -38, 13, -29);
    p.quadraticCurveTo(26, -23, 29, -10); p.rigid(29, -10, () => ctx.lineTo(20, -8)); p.quadraticCurveTo(15, -21, 9, -20);
    ctx.quadraticCurveTo(17, -9, 23, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff8ee'; ctx.strokeStyle = '#a7b4be';
    ctx.beginPath(); ctx.roundRect(-25, 0, 50, 11, 5); ctx.fill(); ctx.stroke();
    p.rigid(27, -9, () => { ctx.beginPath(); ctx.arc(27, -9, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    ctx.restore();
  },
};
