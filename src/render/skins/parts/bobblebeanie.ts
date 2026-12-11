import { tintFill } from '../../gold';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** A short heavy bobble on the crown: it nods, it does not flop. */
const STRENGTH = 0.6;
const FILL = '#3aa39a', EDGE = '#1b5953', BOBBLE = '#f6f1e4', BOBBLE_EDGE = '#a39a86';

/** Quadratic Bézier coordinate. */
const q = (a: number, c: number, b: number, t: number): number => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * b;

/**
 * Bobble beanie in three-quarter view: dome with knit rows and a wool bobble, ribbed brim that follows the head shape
 * (lower at the back on the side of the head, above the eyes at the front; +x on side 0, −x on side 1 via
 * `PartFrame.facing`). The knit rows shift toward the facing side. The eyes stay clear.
 */
export const bobblebeanie: SkinPart = {
  id: 'bobblebeanie',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-25, -20, 25, 13]);
    // wool bobble behind the dome: fluffy edge of arcs, two thread strokes
    const bx = -1, by = -24;
    // the bobble rides on the crown and nods around its root (j1) with the movement
    swingPath(ctx, f, [0, -15], [-1, -24], STRENGTH, f.facing as 1 | -1).rigid(bx, by, () => {
      ctx.fillStyle = BOBBLE; ctx.strokeStyle = BOBBLE_EDGE; ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a0 = i * Math.PI / 5, a1 = a0 + Math.PI / 5, am = (a0 + a1) / 2;
        if (i === 0) ctx.moveTo(bx + Math.cos(a0) * 7.5, by + Math.sin(a0) * 7.5);
        ctx.quadraticCurveTo(bx + Math.cos(am) * 10, by + Math.sin(am) * 9, bx + Math.cos(a1) * 7.5, by + Math.sin(a1) * 7.5);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(bx - 3, by - 1); ctx.quadraticCurveTo(bx - 1, by + 1, bx - 3, by + 4); ctx.moveTo(bx + 2, by - 3); ctx.quadraticCurveTo(bx + 4, by, bx + 2, by + 3); ctx.stroke();
    });
    // dome
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-22, 6); ctx.bezierCurveTo(-24, -12, -12, -18, 1, -18); ctx.bezierCurveTo(14, -18, 23, -12, 22, 3); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // knit rows, offset toward the facing side
    ctx.lineWidth = 1.1;
    for (const x of [-12, -4, 4.5, 12.5]) {
      ctx.beginPath();
      for (let y = -13 + Math.abs(x - 1) * 0.25; y < 0; y += 4) { ctx.moveTo(x - 2, y); ctx.lineTo(x, y + 2); ctx.lineTo(x + 2, y); }
      ctx.stroke();
    }
    // ribbed brim: lower at the back, higher at the front
    const top = [[-24, 3], [-1, -3], [23, 0]] as const, bottom = [[-24, 13], [-1, 11], [23, 8]] as const;
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(top[0][0], top[0][1]); ctx.quadraticCurveTo(top[1][0], top[1][1], top[2][0], top[2][1]);
    ctx.quadraticCurveTo(25, 4, bottom[2][0], bottom[2][1]); ctx.quadraticCurveTo(bottom[1][0], bottom[1][1], bottom[0][0], bottom[0][1]);
    ctx.quadraticCurveTo(-26, 8, top[0][0], top[0][1]); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.1; ctx.beginPath();
    for (let i = 1; i < 11; i++) {
      const t = i / 11;
      ctx.moveTo(q(top[0][0], top[1][0], top[2][0], t), q(top[0][1], top[1][1], top[2][1], t) + 2.2);
      ctx.lineTo(q(bottom[0][0], bottom[1][0], bottom[2][0], t), q(bottom[0][1], bottom[1][1], bottom[2][1], t) - 2.2);
    }
    ctx.stroke();
    ctx.restore();
  },
};
