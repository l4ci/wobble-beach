import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2a2630', EDGE = '#0d0b12';

/**
 * Baskenmütze in Dreiviertelansicht: flache, weiche Scheibe, nach hinten geneigt und überhängend, mit Stielchen obenauf
 * (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`). Der Rand sitzt auf dem Kopf und folgt der Kopfform, hinten
 * tiefer als vorne; die Augen bleiben frei.
 */
export const beret: SkinPart = {
  id: 'beret',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 2);
    const fill = tintFill(ctx, f.tint, FILL, [-31, -13, 22, 13]);
    // Scheibe: hinten tiefer und weiter überhängend
    ctx.beginPath(); ctx.moveTo(19, 8);
    ctx.bezierCurveTo(25, 1, 21, -9, 6, -11);
    ctx.bezierCurveTo(-10, -13, -29, -6, -30, 4);
    ctx.bezierCurveTo(-31, 10, -25, 13, -19, 12);
    ctx.quadraticCurveTo(0, 5, 19, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Falte
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-25, 5); ctx.quadraticCurveTo(-10, -1, 6, 0); ctx.stroke();
    // Stielchen
    ctx.fillStyle = edge;
    ctx.beginPath(); ctx.moveTo(2, -11); ctx.quadraticCurveTo(3, -16, 6, -16.5); ctx.lineTo(5.5, -14.5); ctx.quadraticCurveTo(4.5, -13, 5, -11); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
