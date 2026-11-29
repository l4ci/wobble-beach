import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** One body item: velvet behind the silhouette, folded collar in front. */
export const vampirecape: SkinPart = {
  id: 'vampirecape', anchor: 'body', swatch: '#6e2449',
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.5;
    ctx.fillStyle = f.tint?.fill ?? '#6e2449'; ctx.strokeStyle = f.tint?.edge ?? '#291323';
    ctx.beginPath(); ctx.moveTo(-17, -13); ctx.quadraticCurveTo(-27, 2, -40, 37);
    ctx.quadraticCurveTo(-28, 33, -20, 40); ctx.quadraticCurveTo(0, 32, 20, 40);
    ctx.quadraticCurveTo(28, 33, 40, 37); ctx.quadraticCurveTo(27, 2, 17, -13);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = f.tint?.edge ?? '#291323'; ctx.lineWidth = 1;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 13, -9); ctx.quadraticCurveTo(side * 20, 12, side * 29, 33); ctx.stroke();
    }
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.translate(0, 10);
    ctx.fillStyle = f.tint?.fill ?? '#6e2449'; ctx.strokeStyle = f.tint?.edge ?? '#291323';
    ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(side * 18, -13); ctx.lineTo(side * 12, -3); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#f4c64e'; ctx.beginPath(); ctx.arc(0, -6, 2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
