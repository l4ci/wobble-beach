import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#efe6cf', EDGE = '#8f8266', SHADE = '#c9bc9c';

/**
 * Mumienbinden um den Oberkopf in Dreiviertelansicht: eng anliegende Wickelkappe mit schrägen Bindenlagen, die zur
 * Blickseite ansteigen, und einem losen Ende hinten (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`). Die Kappe
 * liegt auf dem Kopf, hinten tiefer als vorne, und endet über den Augen.
 */
export const mummywrap: SkinPart = {
  id: 'mummywrap',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    // Loses Bindenende hinten
    ctx.beginPath(); ctx.moveTo(-21, 7); ctx.quadraticCurveTo(-31, 8, -37, 14); ctx.lineTo(-32, 16.5);
    ctx.quadraticCurveTo(-27, 12, -20, 12); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Wickelkappe
    ctx.beginPath(); ctx.moveTo(-25, 14); ctx.bezierCurveTo(-27, -8, -13, -12, 1, -12); ctx.bezierCurveTo(14, -12, 26, -6, 25, 8);
    ctx.quadraticCurveTo(10, 4, -4, 9); ctx.quadraticCurveTo(-16, 13, -25, 14); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Bindenlagen
    ctx.save(); ctx.clip();
    ctx.strokeStyle = SHADE; ctx.lineWidth = 1.3;
    for (const y of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(-26, y + 7); ctx.quadraticCurveTo(0, y - 3, 26, y - 3); ctx.stroke(); }
    ctx.strokeStyle = edge; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-21, 0); ctx.lineTo(-8, -7); ctx.moveTo(5, 2); ctx.lineTo(19, -5); ctx.stroke();
    ctx.restore();
    ctx.restore();
  },
};
