import type { SkinPart } from '../types';
import { beginHat } from './hat';

const FILL = '#7fae3a', EDGE = '#3f6418', GOLD = '#f4c64e', GOLD_EDGE = '#8a6015';

/** Wreath curve (quadratic): low on the side of the head at the back, over the crown, at the forehead at the front. */
const P0 = [-23, 13] as const, PC = [-3, -15] as const, P2 = [22, 7] as const;
/** Curve parameter where the tips meet at the front (x ≈ +9, above the eyes). */
const T_FRONT = 0.72;

/** Point and slope angle on the wreath curve. */
const onWreath = (t: number): [number, number, number] => {
  const u = 1 - t;
  const x = u * u * P0[0] + 2 * u * t * PC[0] + t * t * P2[0], y = u * u * P0[1] + 2 * u * t * PC[1] + t * t * P2[1];
  const dx = 2 * u * (PC[0] - P0[0]) + 2 * t * (P2[0] - PC[0]), dy = 2 * u * (PC[1] - P0[1]) + 2 * t * (P2[1] - PC[1]);
  return [x, y, Math.atan2(dy, dx)];
};

/**
 * Laurel wreath in three-quarter view: golden branch around the head with green leaf pairs; at the back it lies low on
 * the side of the head, the tips with the gold berries meet at the front above the eyes (+x on side 0, −x on side 1 via
 * `PartFrame.facing`). The eyes stay clear.
 */
export const laurelwreath: SkinPart = {
  id: 'laurelwreath',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.4);
    // branch
    ctx.strokeStyle = GOLD_EDGE; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(P0[0], P0[1]); ctx.quadraticCurveTo(PC[0], PC[1], P2[0], P2[1]); ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 1.2; ctx.stroke();
    // leaf pairs, tilted toward the front meeting point
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      const t = (i + 0.5) / 10;
      if (Math.abs(t - T_FRONT) < 0.05) continue;
      const [x, y, a] = onWreath(t);
      const toFront = t < T_FRONT ? a : a + Math.PI;
      for (const side of [-1, 1]) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(toFront + side * 0.6);
        ctx.beginPath(); ctx.ellipse(4, 0, 4.6, 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
    // gold berries at the tips at the front
    ctx.fillStyle = GOLD; ctx.strokeStyle = GOLD_EDGE;
    const [fx, fy] = onWreath(T_FRONT);
    for (const dx of [-3, 3]) { ctx.beginPath(); ctx.arc(fx + dx, fy - 3, 1.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  },
};
