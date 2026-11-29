import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f4f1e8', EDGE = '#7d8794', TRIM = '#2fa36b', TRIM_EDGE = '#17603d';

/**
 * Tennisschirm in Dreiviertelansicht: Stirnband ohne Krone, das hinten tiefer um den Kopf läuft; vorne (+x auf Seite 0,
 * −x auf Seite 1 über `PartFrame.facing`) ein breiter, leicht gebogener Schirm mit Randpaspel über den Augen.
 * Der Scheitel bleibt frei, die Augen auch.
 */
export const visor: SkinPart = {
  id: 'visor',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-24, 1, 68, 15]);
    // Stirnband: hinten tiefer, vorne über der Stirn
    ctx.beginPath(); ctx.moveTo(-23, 9); ctx.quadraticCurveTo(0, 0, 24, 4); ctx.lineTo(24, 9.5); ctx.quadraticCurveTo(0, 6, -23, 15); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Schirm
    ctx.beginPath(); ctx.moveTo(13, 4.5); ctx.quadraticCurveTo(32, 2, 44, 8.5); ctx.quadraticCurveTo(28, 11.5, 13, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Paspel an der Schirmkante
    ctx.strokeStyle = TRIM_EDGE; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(44, 8.5); ctx.quadraticCurveTo(28, 11.5, 14, 10); ctx.stroke();
    ctx.strokeStyle = TRIM; ctx.lineWidth = 1.2; ctx.stroke();
    // Klettverschluss hinten
    ctx.fillStyle = edge;
    ctx.beginPath(); ctx.rect(-23.5, 9.5, 2.5, 5); ctx.fill();
    ctx.restore();
  },
};
