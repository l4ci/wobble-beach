import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#3f7a2e', EDGE = '#1d3d14', FEATHER = '#d23a3a', FEATHER_EDGE = '#701818';

/**
 * Pointed Robin Hood hat in three-quarter view: tip and feather to the back, turned-up brim with its point at the front
 * (+x on side 0, −x on side 1 via `PartFrame.facing`). The brim rises towards the front and sits low on the head at the back;
 * the eyes stay clear.
 */
export const robinhoodhat: SkinPart = {
  id: 'robinhoodhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    // Feather behind the crown
    ctx.save(); ctx.translate(-4, -7); ctx.rotate(-0.55);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-6, -10, -4, -24, 0, -32); ctx.bezierCurveTo(4, -24, 6, -10, 0, 0); ctx.closePath();
    fillStroke(ctx, FEATHER, FEATHER_EDGE);
    ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, -28); ctx.stroke();
    ctx.restore();
    // Crown with the tip to the back
    ctx.beginPath(); ctx.moveTo(-24, 11); ctx.quadraticCurveTo(-27, -4, -36, -19); ctx.quadraticCurveTo(-8, -26, 12, -12);
    ctx.quadraticCurveTo(21, -5, 22, 4); ctx.quadraticCurveTo(0, 8, -24, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Turned-up brim: low on the head at the back, rising to the point at the front
    ctx.beginPath(); ctx.moveTo(-26, 15); ctx.quadraticCurveTo(0, 12, 24, 6); ctx.lineTo(31, -5);
    ctx.quadraticCurveTo(12, 2, -26, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-22, 11.5); ctx.quadraticCurveTo(2, 8, 25, 1); ctx.stroke();
    ctx.restore();
  },
};
