import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Denim fills the lower belly; the shared pass clips it at the deformed body path. */
export const overalls: SkinPart = {
  id: 'overalls', anchor: 'body', swatch: '#397ba8', clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.fillStyle = f.tint?.fill ?? '#397ba8'; ctx.strokeStyle = f.tint?.edge ?? '#183b59';
    ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.rect(-40, 17, 80, 26); ctx.fill();
    ctx.beginPath(); ctx.roundRect(-17, 4, 34, 25, 3); ctx.fill(); ctx.stroke();
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.rect(side < 0 ? -17 : 11, -3, 6, 16); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f4c64e'; ctx.beginPath(); ctx.arc(side * 14, 10, 1.7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = f.tint?.fill ?? '#397ba8';
    }
    ctx.beginPath(); ctx.moveTo(-9, 13); ctx.lineTo(9, 13); ctx.lineTo(8, 21);
    ctx.quadraticCurveTo(0, 26, -8, 21); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 29); ctx.lineTo(0, 43); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-38, 19); ctx.lineTo(-19, 19); ctx.moveTo(19, 19); ctx.lineTo(38, 19); ctx.stroke();
    ctx.restore();
  },
};
