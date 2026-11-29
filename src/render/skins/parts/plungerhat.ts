import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#d8322f', EDGE = '#6e1210', WOOD = '#c98b4a', WOOD_EDGE = '#6b4220', SHINE = '#ffffff';

/**
 * Pömpel in Dreiviertelansicht: die Gummiglocke hat sich auf dem Scheitel festgesaugt, ihr Wulstrand liegt an den
 * Kopfseiten tief am Kopf; der Holzstiel ragt schräg nach hinten (−x auf Seite 0, +x auf Seite 1 über
 * `PartFrame.facing`). Die Augen bleiben frei.
 */
export const plungerhat: SkinPart = {
  id: 'plungerhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-20, -15, 19, 11]);
    // Holzstiel, schräg nach hinten, mit Endkappe
    ctx.lineWidth = 8; ctx.strokeStyle = WOOD_EDGE;
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(-7, -36); ctx.stroke();
    ctx.lineWidth = 5; ctx.strokeStyle = WOOD;
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(-7, -36); ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(-7.3, -37, 4.2, 2.6, -0.26, 0, Math.PI * 2); fillStroke(ctx, WOOD, WOOD_EDGE);
    // Gummiglocke: schmaler Hals oben, nach unten weit ausgestellt
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-18, 8);
    ctx.bezierCurveTo(-12, 3, -8, -4, -6, -12);
    ctx.quadraticCurveTo(0, -15, 6, -12);
    ctx.bezierCurveTo(8, -4, 12, 1, 17, 5);
    ctx.quadraticCurveTo(0, 2, -18, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Glanz
    ctx.strokeStyle = SHINE; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-11, 2.5); ctx.quadraticCurveTo(-6, -2, -4.5, -9); ctx.stroke();
    // Wulstrand, an den Seiten tief am Kopf, hinten breiter
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-20, 11);
    ctx.quadraticCurveTo(0, 4, 19, 6);
    ctx.quadraticCurveTo(19, 2.5, 16, 2.5);
    ctx.quadraticCurveTo(0, 0, -17, 5.5);
    ctx.quadraticCurveTo(-21, 7, -20, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
