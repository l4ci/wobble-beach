import { wrapBand } from '../wrap-band';
import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** 70s stage jumpsuit: high collar, rhinestone rows, wide belt. Symmetric, no `facing`. */
export const jumpsuit: SkinPart = {
  id: 'jumpsuit', anchor: 'body', swatch: '#f6f4ee', clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    const fill = f.tint?.fill ?? '#f6f4ee', edge = f.tint?.edge ?? '#8a8576';
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.rect(-40, -2, 80, 44); ctx.fill();
    // Deep V front opening with a high collar on both sides.
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(0, 12); ctx.lineTo(12, -2); ctx.stroke();
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 5, -2); ctx.lineTo(side * 19, -2); ctx.lineTo(side * 12, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // Rhinestone rows down the chest and along the flared hem seams.
    ctx.fillStyle = '#7fd4ff';
    for (let y = 14; y <= 38; y += 6) for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.arc(side * 17, y, 1.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#ffd23f';
    for (let x = -30; x <= 30; x += 10) { ctx.beginPath(); ctx.arc(x, 5, 1.2, 0, Math.PI * 2); ctx.fill(); }
    // Wide belt with big buckle (own gold, independent of the tint).
    ctx.fillStyle = '#c9a227'; ctx.strokeStyle = '#6b5410';
    wrapBand(ctx, f, 12, 10, 24);
    ctx.beginPath(); ctx.roundRect(-8, 14, 16, 10, 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#7fd4ff'; ctx.beginPath(); ctx.arc(0, 19, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
