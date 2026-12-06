import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const BEADS: ReadonlyArray<readonly [number, number, string]> = [
  [-18, 2, '#ffd21f'], [-10, 7, '#ff6b8a'], [0, 9, '#ffffff'], [10, 7, '#ffd21f'], [18, 2, '#ff6b8a'],
];

/** Flower garland at the neck, five flowers on a flat arc. With a variant colour all flowers are one colour. */
export const lei: SkinPart = {
  id: 'lei',
  anchor: 'neck', swatch: '#ff9f43', // chosen dot: the lei strings several bead colours
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.strokeStyle = f.tint?.edge ?? f.palette.line; ctx.lineWidth = 1.2;
    for (const [x, y, c] of BEADS) {
      ctx.fillStyle = f.tint?.fill ?? c; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
