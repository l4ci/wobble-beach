import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#ff5a7a', EDGE = '#a3203d', DOT = '#fff4d6', POM = '#ffd21f', POM_EDGE = '#a3830a';

/** Quadratic Bézier coordinate. */
const q = (a: number, c: number, b: number, t: number): number => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * b;

/**
 * Pointed party hat in three-quarter view: cone with dots, pompom at the tip, ruffled rim. The dots crowd
 * towards the facing side (+x on side 0, −x on side 1 via `PartFrame.facing`); the ruffled rim follows the head shape and sits
 * lower at the back than the front. The eyes stay clear.
 */
export const partyhat: SkinPart = {
  id: 'partyhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-20, -37, 19, 13]);
    // Cone, tip slightly to the back
    ctx.beginPath(); ctx.moveTo(-18, 8); ctx.lineTo(-2, -30); ctx.lineTo(16, 4); ctx.quadraticCurveTo(-1, 10, -18, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Dots, crowded to the facing side
    ctx.fillStyle = DOT;
    for (const [x, y, r] of [[-6, -1, 2.2], [6, -6, 2.4], [-1, -14, 2], [4, -21, 1.6], [12, 0, 1.8], [-9, -9, 1.4]] as const) {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // Ruffled rim along the cone base: lower at the back, higher at the front
    const top = [[-20, 8], [-1, 2], [18, 4]] as const, n = 7;
    const at = (t: number, dy: number): [number, number] => [q(top[0][0], top[1][0], top[2][0], t), q(top[0][1], top[1][1], top[2][1], t) + dy];
    ctx.fillStyle = POM; ctx.strokeStyle = POM_EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(...at(0, 0));
    for (let i = 1; i <= n; i++) {
      const [mx, my] = at((i - 0.5) / n, 9.5 + (i % 2));
      const [ex, ey] = at(i / n, 1);
      ctx.quadraticCurveTo(mx, my, ex, ey);
    }
    ctx.lineTo(...at(1, 0));
    ctx.quadraticCurveTo(top[1][0], top[1][1], top[0][0], top[0][1]); ctx.closePath(); ctx.fill(); ctx.stroke();
    // Pompom
    ctx.beginPath(); ctx.arc(-2, -31, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
