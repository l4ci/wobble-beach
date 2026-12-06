import type { SkinPart } from '../types';
import { beginHat } from './hat';

const FILL = '#e0302c', EDGE = '#7a1412', SHINE = '#ff7466';

/** Lobes in a row lengthwise over the crown: [x, y, half width, half length, tilt]; the highest one sits front-centre. */
const LOBES: readonly (readonly [number, number, number, number, number])[] = [
  [-10.5, -2, 3, 5, -0.5], [-4, -7, 3.2, 7, -0.2], [3.5, -10, 3.4, 8.5, 0.05], [10.5, -6, 3.1, 6.5, 0.38],
];

/**
 * Rooster comb in three-quarter view: red comb of round lobes standing in a row lengthwise over the crown;
 * the base lies flat on the head, the highest lobe is offset toward the front (+x on side 0, −x on side 1 via
 * `PartFrame.facing`).
 */
export const chickencomb: SkinPart = {
  id: 'chickencomb',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 3.2);
    const shapes = (): void => {
      ctx.beginPath(); ctx.ellipse(1, 4, 13.5, 3.4, 0, 0, Math.PI * 2);
      for (const [x, y, w, l, a] of LOBES) { ctx.moveTo(x + w * Math.cos(a), y + w * Math.sin(a)); ctx.ellipse(x, y, w, l, a, 0, Math.PI * 2); }
    };
    // edge of all shapes first, then the fill on top: one continuous outer outline without inner lines
    shapes(); ctx.strokeStyle = edge; ctx.stroke();
    shapes(); ctx.fillStyle = fill; ctx.fill();
    // highlight strokes
    ctx.strokeStyle = SHINE; ctx.lineWidth = 1.4;
    for (const [x, y, , , a] of LOBES) {
      ctx.beginPath(); ctx.ellipse(x, y, 1.6, 3.4, a, Math.PI * 1.05, Math.PI * 1.45); ctx.stroke();
    }
    ctx.restore();
  },
};
