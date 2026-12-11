import { tintFill } from '../../gold';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2a2630', EDGE = '#0d0b12', TASSEL = '#f4c64e', TASSEL_EDGE = '#8a6015';
/** Light cord and tassel hanging free from the board corner: a bit more than medium (#2302). */
const STRENGTH = 1.2;

/**
 * Graduation cap in three-quarter view: cap with a flat board seen at an angle, its front corner pointing toward the
 * facing side (+x on side 0, −x on side 1 via `PartFrame.facing`), a button in the middle and a tassel hanging down at
 * the back. The cap sits on the head and reaches lower on the side of the head at the back; the eyes stay clear.
 */
export const gradcap: SkinPart = {
  id: 'gradcap',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-29, -20, 28, 12]);
    // cap
    ctx.beginPath(); ctx.moveTo(-21, 11); ctx.lineTo(-19, -8); ctx.quadraticCurveTo(1, -3, 19, -9); ctx.lineTo(20, 7);
    ctx.quadraticCurveTo(0, 5, -21, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // board (rhombus seen from above)
    const board = (): void => {
      ctx.beginPath(); ctx.moveTo(-29, -11); ctx.lineTo(-4, -19); ctx.lineTo(28, -13); ctx.lineTo(5, -5); ctx.closePath();
    };
    board(); fillStroke(ctx, fill, edge);
    // board edge
    ctx.beginPath(); ctx.moveTo(-29, -11); ctx.lineTo(-29, -9); ctx.lineTo(5, -3); ctx.lineTo(28, -11); ctx.lineTo(28, -13); ctx.lineTo(5, -5); ctx.closePath();
    fillStroke(ctx, edge, edge);
    // tassel: button → rear corner → down; the cord on the board stays, the hanging end bends below the corner
    const p = swingPath(ctx, f, [-27, -10], [-27, -1], STRENGTH, f.facing as 1 | -1);
    ctx.strokeStyle = TASSEL; ctx.lineWidth = 1.6;
    ctx.beginPath(); p.moveTo(0, -12); p.quadraticCurveTo(-15, -13, -27, -10); p.lineTo(-27, -1); ctx.stroke();
    ctx.fillStyle = TASSEL; ctx.strokeStyle = TASSEL_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); p.moveTo(-28.5, -2); p.lineTo(-25.5, -2); p.lineTo(-24.5, 7); p.lineTo(-29.5, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -12, 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
