import type { SkinPart } from '../types';
import { hatTransform } from './hat';
export const antlers: SkinPart = {
  id: 'antlers', anchor: 'head-top', swatch: '#a77545',
  draw(ctx, f) {
    ctx.save(); hatTransform(ctx, f, true);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // Registered facing keeps even the antialiased branch edges mirrored.
    for (const side of [-1, 1]) {
      ctx.save(); ctx.scale(side, 1);
      for (const [ink, width] of [[f.tint?.edge ?? '#51301e', 5.8], [f.tint?.fill ?? '#a77545', 3.2]] as const) {
        ctx.strokeStyle = ink; ctx.lineWidth = width; ctx.beginPath();
        ctx.moveTo(15, 3); ctx.lineTo(26, -15); ctx.lineTo(27, -36);
        ctx.moveTo(23, -10); ctx.lineTo(35, -16); ctx.lineTo(38, -25);
        ctx.moveTo(27, -23); ctx.lineTo(17, -29); ctx.lineTo(16, -35); ctx.stroke();
      }
      ctx.restore();
    }
    ctx.fillStyle = '#bd3345'; ctx.strokeStyle = '#782235'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.roundRect(-23, 2, 46, 7, 3); ctx.fill(); ctx.stroke(); ctx.restore();
  },
};
