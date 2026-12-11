import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Short loose cloth end: medium swing. */
const STRENGTH = 1;
const FILL = '#efe6cf', EDGE = '#8f8266', SHADE = '#c9bc9c';

/**
 * Mummy bandages around the upper head in three-quarter view: tight wrapped cap with diagonal bandage layers rising
 * towards the facing side, and a loose end at the back (+x on side 0, −x on side 1 via `PartFrame.facing`). The cap
 * sits on the head, lower at the back than the front, and ends above the eyes.
 */
export const mummywrap: SkinPart = {
  id: 'mummywrap',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    // Loose bandage end at the back
    const p = swingPath(ctx, f, [-22, 9.5], [-29, 12], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-21, 7); p.quadraticCurveTo(-31, 8, -37, 14); p.lineTo(-32, 16.5);
    p.quadraticCurveTo(-27, 12, -20, 12); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Wrapped cap
    ctx.beginPath(); ctx.moveTo(-25, 14); ctx.bezierCurveTo(-27, -8, -13, -12, 1, -12); ctx.bezierCurveTo(14, -12, 26, -6, 25, 8);
    ctx.quadraticCurveTo(10, 4, -4, 9); ctx.quadraticCurveTo(-16, 13, -25, 14); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Bandage layers
    ctx.save(); ctx.clip();
    ctx.strokeStyle = SHADE; ctx.lineWidth = 1.3;
    for (const y of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(-26, y + 7); ctx.quadraticCurveTo(0, y - 3, 26, y - 3); ctx.stroke(); }
    ctx.strokeStyle = edge; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-21, 0); ctx.lineTo(-8, -7); ctx.moveTo(5, 2); ctx.lineTo(19, -5); ctx.stroke();
    ctx.restore();
    ctx.restore();
  },
};
