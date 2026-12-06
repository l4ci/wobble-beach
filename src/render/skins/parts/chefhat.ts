import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#fbfaf6', EDGE = '#8f969e', SHADE = '#dfe2e6';

/**
 * Chef's hat in three-quarter view: pleated band around the head and a puffed top that falls slightly back.
 * The pleats get closer toward the facing side (+x on side 0, −x on side 1 via `PartFrame.facing`). The band
 * sits on the head, lower at the back than at the front; the eyes stay clear.
 */
export const chefhat: SkinPart = {
  id: 'chefhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    // puffed top, tilted back
    ctx.beginPath(); ctx.moveTo(-19, -3);
    ctx.bezierCurveTo(-37, -5, -36, -29, -20, -28);
    ctx.bezierCurveTo(-17, -40, 10, -41, 12, -29);
    ctx.bezierCurveTo(27, -29, 28, -8, 17, -5); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // pleats
    ctx.strokeStyle = SHADE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-11, -8); ctx.quadraticCurveTo(-15, -20, -12, -29); ctx.moveTo(5, -8); ctx.quadraticCurveTo(8, -20, 5, -29); ctx.stroke();
    // band, lower at the back
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-22, 12); ctx.lineTo(-21, -3); ctx.quadraticCurveTo(-1, -9, 19, -6); ctx.lineTo(21, 7);
    ctx.quadraticCurveTo(7, 4, -6, 8); ctx.quadraticCurveTo(-15, 12, -22, 12); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.strokeStyle = SHADE; ctx.lineWidth = 1.2; ctx.beginPath();
    for (const [x, y0, y1] of [[-16, -4, 10.5], [-9, -5.5, 9], [-2, -6.5, 7], [5, -6.8, 5.6], [11, -6.6, 5.3], [16, -6.2, 6]] as const) { ctx.moveTo(x, y0 + 0.8); ctx.lineTo(x, y1 - 0.8); }
    ctx.stroke();
    ctx.restore();
  },
};
