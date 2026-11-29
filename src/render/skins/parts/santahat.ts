import type { SkinPart } from '../types';
import { hatTransform } from './hat';
/** Soft drooping red cap; white fur stays white independently of hair dye. */
export const santahat: SkinPart = {
  id: 'santahat', anchor: 'head-top', swatch: '#dc3545',
  draw(ctx, f) {
    ctx.save(); hatTransform(ctx, f, true);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.6; ctx.strokeStyle = f.tint?.edge ?? '#942331'; ctx.fillStyle = f.tint?.fill ?? '#dc3545';
    ctx.beginPath(); ctx.moveTo(-23, 4); ctx.bezierCurveTo(-22, -29, -3, -38, 13, -29);
    ctx.quadraticCurveTo(26, -23, 29, -10); ctx.lineTo(20, -8); ctx.quadraticCurveTo(15, -21, 9, -20);
    ctx.quadraticCurveTo(17, -9, 23, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff8ee'; ctx.strokeStyle = '#a7b4be';
    ctx.beginPath(); ctx.roundRect(-25, 0, 50, 11, 5); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(27, -9, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
