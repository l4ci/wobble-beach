import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Buoyant vest: two front panels, centre zip, cross strap and a buckle. */
export const lifevest: SkinPart = {
  id: 'lifevest', anchor: 'body', swatch: '#f08a24', clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.fillStyle = f.tint?.fill ?? '#f08a24'; ctx.strokeStyle = f.tint?.edge ?? '#8a3f00';
    ctx.lineWidth = 1.4; ctx.lineJoin = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(s < 0 ? -42 : 2, 0, 40, 30, 5); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#fff8ee';
    ctx.fillRect(-42, 12, 84, 4);
    ctx.strokeStyle = f.tint?.edge ?? '#8a3f00'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-42, 12); ctx.lineTo(42, 12); ctx.moveTo(-42, 16); ctx.lineTo(42, 16); ctx.stroke();
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 30); ctx.stroke();
    ctx.fillStyle = '#e8e8e8'; ctx.strokeStyle = '#555'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(-3, 11, 6, 6, 1); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
