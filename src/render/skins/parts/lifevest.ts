import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Buoyant vest: two front panels, centre zip, cross strap and a buckle. */
export const lifevest: SkinPart = {
  id: 'lifevest', anchor: 'body', swatch: '#f08a24', clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.fillStyle = f.tint?.fill ?? '#f08a24';
    ctx.lineWidth = 2; ctx.strokeStyle = '#14244d'; ctx.lineJoin = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(s < 0 ? -42 : 2, 0, 40, 30, 5); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#fff8ee'; ctx.lineWidth = 1;
    for (const x of [-20, 10]) {
      ctx.beginPath(); ctx.roundRect(x, 4, 10, 4, 1); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#14244d'; ctx.fillRect(-42, 11, 84, 7); ctx.fillRect(-1, 1, 2, 28);
    ctx.fillStyle = '#fff8ee'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(-5, 10, 10, 9, 1.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#14244d'; ctx.fillRect(-2.5, 12.5, 5, 4);
    ctx.restore();
  },
};
