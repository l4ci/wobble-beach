import { swingPath } from '../swing';
import type { SkinPart } from '../types';

/** Small interlocking metal links on a flat neck arc. */
const LINKS: ReadonlyArray<readonly [number, number, number]> = [
  [-22, 0, 0.55], [-17, 3, 0.4], [-12, 5.5, 0.3], [-6, 7.5, 0.15],
  [0, 8, 0], [6, 7.5, -0.15], [12, 5.5, -0.3], [17, 3, -0.4], [22, 0, -0.55],
];

/** A heavy chain lying on the chest: only its lower loop sways a little. */
const STRENGTH = 0.5;

export const goldchain: SkinPart = {
  id: 'goldchain',
  anchor: 'neck', swatch: '#f4c64e', swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    const fill = f.tint?.fill ?? '#f4c64e', edge = f.tint?.edge ?? '#8a6015';
    // The loop hinges at the neck (y 0) and bends to its lowest link (y 8); each link rides on it.
    const loop = swingPath(ctx, f, [0, 0], [0, 8], STRENGTH, 1);
    for (const [x, y, rot] of LINKS) {
      loop.rigid(x, y, () => {
        ctx.beginPath(); ctx.ellipse(x, y, 3, 1.8, rot, 0, Math.PI * 2);
        ctx.strokeStyle = edge; ctx.lineWidth = 3; ctx.stroke();
        ctx.strokeStyle = fill; ctx.lineWidth = 1.6; ctx.stroke();
      });
    }
    ctx.restore();
  },
};
