import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#5cb34a', EDGE = '#265a1c', EYE = '#ffffff', PUPIL = '#1d1a20', CHEEK = '#f39ab8';

/** Bulging eyes: [x, y, radius]; the rear one first, the front one larger. */
const EYES = [[-7, -13, 6.5], [11, -12.5, 7.5]] as const;

/**
 * Frog hood in three-quarter view: the hood sits close on the crown and sides of the head and reaches lower at the back;
 * the face opening, the wide frog mouth and the larger bulging eye sit at the front (+x on side 0, −x on side 1 via
 * `PartFrame.facing`). The face stays clear.
 */
export const froghood: SkinPart = {
  id: 'froghood',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    ctx.translate(0, 4);
    const fill = tintFill(ctx, f.tint, FILL, [-27, -21, 27, 15]);
    // bulging eyes behind the dome
    for (const [x, y, r] of EYES) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); fillStroke(ctx, fill, edge); }
    // hood: dome close to the head, low at the back, the face opening above the forehead at the front
    ctx.beginPath(); ctx.moveTo(-24, 14);
    ctx.bezierCurveTo(-28, -6, -12, -12, 3, -12);
    ctx.bezierCurveTo(18, -12, 27, -4, 26, 8);
    ctx.quadraticCurveTo(10, 3, -6, 8);
    ctx.quadraticCurveTo(-14, 14, -24, 14); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // hem of the face opening
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(24.5, 4.5); ctx.quadraticCurveTo(10, 0, -4, 5); ctx.stroke();
    // eyeballs with pupils, looking forward
    for (const [x, y, r] of EYES) {
      ctx.beginPath(); ctx.arc(x, y - 1, r * 0.62, 0, Math.PI * 2);
      fillStroke(ctx, EYE, edge);
      ctx.fillStyle = PUPIL;
      ctx.beginPath(); ctx.ellipse(x + 1, y - 0.5, r * 0.35, r * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    }
    // frog mouth and cheeks at the front
    ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-3, -4); ctx.quadraticCurveTo(10, 1, 22, -4); ctx.stroke();
    ctx.fillStyle = CHEEK;
    ctx.beginPath(); ctx.ellipse(22.5, -1.5, 2.4, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-4, -2, 2, 1.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
