import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f2b632', EDGE = '#8a5a12', HATCH = '#c47f1a', SEED = '#6b3f0a';
const LEAF = '#4f9e3a', LEAF_LIGHT = '#7cc35a', LEAF_EDGE = '#24561a';

/**
 * Pineapple hat in three-quarter view: half a pineapple with a diamond pattern and seed dots, topped by a crown of pointed leaves
 * leaning slightly to the facing side (+x on side 0, −x on side 1 via `PartFrame.facing`). The fruit sits on the head and
 * reaches lower down the head side at the back; the eyes stay clear.
 */
export const pineapplehat: SkinPart = {
  id: 'pineapplehat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    // Leaf crown behind the fruit
    const leaves: readonly (readonly [number, number, number])[] = [
      [-11, -26, 1], [16, -26, 1], [-6, -35, 0], [10, -35, 0], [3, -40, 1],
    ];
    ctx.strokeStyle = LEAF_EDGE; ctx.lineWidth = 1.3;
    for (const [tx, ty, light] of leaves) {
      ctx.fillStyle = light ? LEAF_LIGHT : LEAF;
      const bx = 1 + tx * 0.25;
      ctx.beginPath(); ctx.moveTo(bx - 4, -10); ctx.quadraticCurveTo(bx + (tx - bx) * 0.6 - 3, (ty - 10) / 2, tx, ty);
      ctx.quadraticCurveTo(bx + (tx - bx) * 0.6 + 3, (ty - 10) / 2, bx + 4, -10); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    // Fruit
    const body = (): void => {
      ctx.beginPath(); ctx.moveTo(-21, 11); ctx.bezierCurveTo(-23, -6, -11, -15, 1, -15); ctx.bezierCurveTo(13, -15, 22, -6, 21, 7);
      ctx.quadraticCurveTo(0, 5, -21, 11); ctx.closePath();
    };
    body(); fillStroke(ctx, fill, edge);
    // Diamond pattern
    ctx.save(); body(); ctx.clip();
    ctx.strokeStyle = HATCH; ctx.lineWidth = 1.1;
    for (let k = -36; k <= 36; k += 7) {
      ctx.beginPath(); ctx.moveTo(k - 15, 12); ctx.lineTo(k + 13, -16); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(k + 17, 12); ctx.lineTo(k - 11, -16); ctx.stroke();
    }
    ctx.fillStyle = SEED;
    for (let row = 0; row < 3; row++) {
      const y = -9.5 + row * 7;
      for (let x = -15 + (row % 2) * 3.5; x <= 18; x += 7) { ctx.beginPath(); ctx.arc(x, y, 0.9, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
    ctx.strokeStyle = edge; ctx.lineWidth = 1.8; body(); ctx.stroke();
    ctx.restore();
  },
};
