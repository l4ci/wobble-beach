import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Inflatable ring around the belly. It follows the wobbling edges and may poke out past the body. */
export const swimring: SkinPart = {
  id: 'swimring', anchor: 'body', swatch: '#f4d03f',
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    const e = f.bodyEdgesAt?.(12) ?? { left: -24, right: 24 };
    const l = e.left - 7, r = e.right + 7, w = r - l;
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.4;
    ctx.fillStyle = f.tint?.fill ?? '#f4d03f'; ctx.strokeStyle = f.tint?.edge ?? '#8a6d00';
    ctx.beginPath(); ctx.roundRect(l, 4, w, 18, 9); ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#fff8ee';
    const n = 6, seg = w / n;
    for (let i = 1; i < n; i += 2) ctx.fillRect(l + i * seg, 3, seg, 20);
    ctx.restore();
    ctx.beginPath(); ctx.roundRect(l, 4, w, 18, 9); ctx.stroke();
    ctx.strokeStyle = '#fffbe8'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(l + 9, 8); ctx.lineTo(l + w * 0.3, 8); ctx.stroke();
    ctx.restore();
  },
};
