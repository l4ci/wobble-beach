import type { SkinPart } from '../types';

/**
 * Sommersprossen am Augenlinien-Anker: kräftige dunkle Punkte, unregelmäßig gestreut unter beiden Augen und auf den
 * äußeren Wangen, symmetrisch; groß genug für kleine Kacheln, die Augen bleiben frei.
 */
const DOTS: readonly (readonly [number, number, number])[] = [
  [0, 6.2, 1.2], [3.3, 7.3, 1.5], [7.4, 6.7, 1.75], [10.8, 7.6, 1.25], [12.6, 5.5, 1.3], [15.6, 7.1, 1.5], [17.4, 3.4, 1.5], [19.4, 6.4, 1.1],
];

export const freckles: SkinPart = {
  id: 'freckles',
  anchor: 'eye-line',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.fillStyle = f.tint?.fill ?? '#6a2408';
    for (const s of [-1, 1]) for (const [x, y, r] of DOTS) { ctx.beginPath(); ctx.arc(s * x, y, r, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
