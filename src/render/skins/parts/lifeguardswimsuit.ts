import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#e0323c', EDGE = '#8a1820', CROSS = '#fbfaf6';

/** Lifeguard swimsuit: single-colour one-piece with straps, high leg cut and a white cross on the chest; symmetric. */
export const lifeguardswimsuit: SkinPart = {
  id: 'lifeguardswimsuit', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    // straps
    ctx.lineWidth = 1.2;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 13, 7); ctx.lineTo(s * 16, -2); ctx.lineTo(s * 21, -2); ctx.lineTo(s * 19, 7); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    // one-piece with round neckline and high leg cut
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-42, 4); ctx.lineTo(-19, 4); ctx.quadraticCurveTo(0, 16, 19, 4); ctx.lineTo(42, 4);
    ctx.lineTo(42, 30); ctx.quadraticCurveTo(22, 30, 11, 44); ctx.lineTo(-11, 44); ctx.quadraticCurveTo(-22, 30, -42, 30); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // lifeguard cross
    ctx.fillStyle = CROSS; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.rect(-2.5, 15, 5, 14); ctx.rect(-7, 19.5, 14, 5); ctx.fill();
    ctx.restore();
  },
};
