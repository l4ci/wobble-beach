import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';

/** Bow tie at the neck: two wings around a knot, offset 4 units toward the facing side, x ±12, y −2…8. */
export const bowtie: SkinPart = {
  id: 'bowtie',
  anchor: 'neck', swatch: '#d9475f',
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.translate(f.facing * 4, 0);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? '#d9475f', edge = f.tint?.edge ?? '#8f2a3a';
    for (const s of [1, -1]) {
      ctx.beginPath(); ctx.moveTo(s * 1.5, 3); ctx.lineTo(s * 12, -2); ctx.quadraticCurveTo(s * 10, 3, s * 12, 8); ctx.closePath();
      fillStroke(ctx, fill, edge);
    }
    ctx.beginPath(); ctx.rect(-2.6, 0, 5.2, 6); fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
