import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { hatTransform } from './hat';
/** Long soft felt tip: it flops a bit more than medium; the band stays on the head. */
const STRENGTH = 1.2;
export const elfhat: SkinPart = {
  id: 'elfhat', anchor: 'head-top', swatch: '#279655', swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); hatTransform(ctx, f, true);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.6; ctx.strokeStyle = f.tint?.edge ?? '#155c39'; ctx.fillStyle = f.tint?.fill ?? '#279655';
    // the tip above the crown bends from j1; the cone's base and the band stay fixed
    const p = swingPath(ctx, f, [3, -10], [9, -23], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-24, 5); p.quadraticCurveTo(-13, -13, 15, -35);
    p.quadraticCurveTo(10, -15, 24, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#cf3545'; ctx.strokeStyle = '#8c2432';
    ctx.beginPath(); ctx.moveTo(-25, 2); ctx.lineTo(25, 2); ctx.lineTo(25, 10);
    for (const x of [17, 0, -17]) { ctx.lineTo(x, 5); ctx.lineTo(x - 8, 10); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f3c94e'; ctx.strokeStyle = '#8f6820';
    p.rigid(15, -35, () => { ctx.beginPath(); ctx.arc(15, -35, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    ctx.restore();
  },
};
