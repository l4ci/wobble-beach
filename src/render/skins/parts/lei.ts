import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

const BEADS: ReadonlyArray<readonly [number, number, string]> = [
  [-18, 2, '#ffd21f'], [-10, 7, '#ff6b8a'], [0, 9, '#ffffff'], [10, 7, '#ffd21f'], [18, 2, '#ff6b8a'],
];

/** Flower garland at the neck, five flowers on a flat arc. With a variant colour all flowers are one colour. */
/** The garland lies on the chest: only its lower loop sways a little. */
const STRENGTH = 0.5;

export const lei: SkinPart = {
  id: 'lei',
  anchor: 'neck', swatch: '#ff9f43', swing: STRENGTH, // chosen dot: the lei strings several bead colours
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.strokeStyle = f.tint?.edge ?? f.palette.line; ctx.lineWidth = 1.2;
    // The loop hinges at the neck (y 0) and bends to its lowest flower (y 9); each flower rides on it.
    const loop = swingPath(ctx, f, [0, 0], [0, 9], STRENGTH, 1);
    for (const [x, y, c] of BEADS) {
      ctx.fillStyle = f.tint?.fill ?? c; loop.rigid(x, y, () => { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    }
    ctx.restore();
  },
};
