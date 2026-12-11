import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Upright feather plume: the quills are stiff at the base, so a bit less than medium (#2302). */
const STRENGTH = 0.8;
const FILL = '#9aa5b1', EDGE = '#46505c', PLUME = '#c8323c', PLUME_EDGE = '#6e1520';

/**
 * Steel knight helmet with raised visor and plume, in three-quarter view: visor and face opening
 * sit at the front (+x on side 0, −x on side 1 via `PartFrame.facing`), at the back the cheek and neck guard reaches lower.
 * The lower edge follows the head shape; the eyes stay clear.
 */
export const knighthelmet: SkinPart = {
  id: 'knighthelmet',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    // plume on the crown, blown back
    for (const a of [-0.75, -0.4, -0.05]) {
      ctx.save(); ctx.translate(-2, -22); ctx.rotate(a);
      // each feather bends along its own axis above the quill (a rotation keeps the frame's x sign)
      const p = swingPath(ctx, f, [0, -3], [0, -11], STRENGTH, f.facing as 1 | -1);
      ctx.beginPath(); p.moveTo(0, 0); p.bezierCurveTo(-7, -5, -5, -16, 0, -19); p.bezierCurveTo(5, -16, 7, -5, 0, 0); ctx.closePath();
      fillStroke(ctx, PLUME, PLUME_EDGE);
      ctx.beginPath(); p.moveTo(0, -2); p.lineTo(0, -16); ctx.stroke();
      ctx.restore();
    }
    // bell: brow edge above the eyes at the front, cheek and neck guard along the head shape at the back
    ctx.beginPath(); ctx.moveTo(-26, 15); ctx.lineTo(-27, 0); ctx.bezierCurveTo(-27, -17, -14, -24, -1, -24);
    ctx.bezierCurveTo(13, -24, 25, -16, 25, -2); ctx.lineTo(25, 11); ctx.quadraticCurveTo(12, 8, 0, 11);
    ctx.bezierCurveTo(-5, 12, -8, 16, -13, 16); ctx.quadraticCurveTo(-20, 16.5, -26, 15); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // comb
    ctx.beginPath(); ctx.moveTo(-1, -24); ctx.quadraticCurveTo(-3, -18, -4, -12); ctx.stroke();
    // raised visor at the front with eye slits
    ctx.beginPath(); ctx.moveTo(-3, 5); ctx.lineTo(-2, -7); ctx.quadraticCurveTo(13, -15, 26, -7); ctx.lineTo(26, 4);
    ctx.quadraticCurveTo(12, 0, -3, 5); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(4, -4); ctx.quadraticCurveTo(9, -6, 13, -6.5); ctx.moveTo(16, -6.5); ctx.quadraticCurveTo(20, -6, 24, -4); ctx.stroke();
    // rivet at the visor hinge (visible at the back)
    ctx.fillStyle = edge; ctx.beginPath(); ctx.arc(-3, -1, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
