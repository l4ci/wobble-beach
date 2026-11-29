import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Retro striped swimsuit: clipped to the deformed body, so it follows the contour. */
export const stripedswimsuit: SkinPart = {
  id: 'stripedswimsuit', anchor: 'body', swatch: '#d94a4a', clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.fillStyle = '#fff8ee'; ctx.fillRect(-42, -2, 84, 45);
    ctx.fillStyle = f.tint?.fill ?? '#d94a4a';
    for (let y = 1; y < 44; y += 10) ctx.fillRect(-42, y, 84, Math.min(5, 43 - y));
    ctx.strokeStyle = f.tint?.edge ?? '#7a1f1f'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-19, -2); ctx.lineTo(-17, 6); ctx.moveTo(19, -2); ctx.lineTo(17, 6); ctx.stroke();
    ctx.restore();
  },
};
