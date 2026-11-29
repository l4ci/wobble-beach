import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
export const santaoutfit: SkinPart = {
  id: 'santaoutfit', anchor: 'body', swatch: '#dc3545', clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.fillStyle = f.tint?.fill ?? '#dc3545'; ctx.strokeStyle = f.tint?.edge ?? '#942331'; ctx.lineWidth = 1.2;
    // Low neckline keeps the real face clear on every silhouette.
    ctx.beginPath(); ctx.rect(-40, -2, 80, 45); ctx.fill();
    ctx.fillStyle = '#fff8ee';
    ctx.beginPath(); ctx.rect(-3, -2, 6, 44); ctx.rect(-40, 37, 80, 6); ctx.fill();
    ctx.fillStyle = '#29252b'; ctx.fillRect(-40, 27, 80, 6);
    ctx.fillStyle = '#efc34e'; ctx.strokeStyle = '#8c641b';
    ctx.beginPath(); ctx.roundRect(-6, 26, 12, 8, 1); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#29252b'; ctx.fillRect(-3, 28, 6, 4);
    ctx.fillStyle = '#fff8ee';
    ctx.beginPath(); ctx.moveTo(-24, -2); ctx.lineTo(0, 5); ctx.lineTo(24, -2); ctx.lineTo(16, 8); ctx.lineTo(0, 2); ctx.lineTo(-16, 8); ctx.closePath(); ctx.fill();
    ctx.restore();
  },
};
