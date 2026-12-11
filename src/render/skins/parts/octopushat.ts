import { tintFill } from '../../gold';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Soft, short tentacles: a bit above medium. */
const STRENGTH = 1.2;
const FILL = '#e8628a', EDGE = '#7a1f3d', SUCKER = '#f8c6d4', EYE = '#ffffff', PUPIL = '#1d1a20';

/** Tentacles at the head sides: start point, control point, end, curl control point, curl end. */
const ARMS = [
  [[-19, 4], [-28, 6], [-26, 12], [-24, 15], [-20, 12.5]],
  [[-12, 7], [-16, 10], [-14, 13], [-12, 15], [-10, 12.5]],
  [[15, 5], [22, 5.5], [22, 8.5], [22, 11], [18.5, 10]],
] as const;

/**
 * Octopus hat in three-quarter view: the mantle sits as a dome on the crown, the octopus eyes sit at the front
 * (+x on side 0, −x on side 1 via `PartFrame.facing`). The tentacles hang down the head sides, longer at the back,
 * short and curled above the temple at the front; the face stays clear.
 */
export const octopushat: SkinPart = {
  id: 'octopushat',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-27, -29, 25, 18]);
    // Tentacles: dark outline, arm colour on top; each arm bends from its root under the mantle
    const arms = [[[-19, 4], [-24, 9]], [[-12, 7], [-14, 11]], [[15, 5], [21, 7]]] as const;
    const swings = arms.map(([j1, j2]) => swingPath(ctx, f, j1, j2, STRENGTH, f.facing as 1 | -1));
    for (const [w, style] of [[6.4, edge], [3.8, fill]] as const) {
      ctx.lineWidth = w; ctx.strokeStyle = style;
      ARMS.forEach(([a, b, c, d, e], i) => {
        const p = swings[i];
        ctx.beginPath(); p.moveTo(a[0], a[1]);
        p.quadraticCurveTo(b[0], b[1], c[0], c[1]); p.quadraticCurveTo(d[0], d[1], e[0], e[1]);
        ctx.stroke();
      });
    }
    // Suckers on the long rear arm
    ctx.fillStyle = SUCKER;
    for (const [x, y] of [[-24.5, 8], [-25, 11.5], [-22, 13.8]] as const) swings[0].rigid(x, y, () => { ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill(); });
    // Mantle: dome on the crown, a bit lower at the back
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-22, 8);
    ctx.bezierCurveTo(-26, -12, -12, -28, 2, -28);
    ctx.bezierCurveTo(17, -28, 25, -13, 21, 6);
    ctx.quadraticCurveTo(0, 2, -22, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Spots on the dome
    ctx.fillStyle = edge;
    for (const [x, y, r] of [[-11, -16, 2.2], [-4, -22, 1.6], [-15, -6, 1.5]] as const) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    // Octopus eyes at the front, the front one larger, looking forward
    for (const [x, y, r] of [[3, -7, 3.6], [13, -7, 4.4]] as const) {
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(x, y, r * 0.85, r, 0, 0, Math.PI * 2); fillStroke(ctx, EYE, edge);
      ctx.fillStyle = PUPIL; ctx.beginPath(); ctx.arc(x + r * 0.3, y + 0.5, r * 0.45, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },
};
