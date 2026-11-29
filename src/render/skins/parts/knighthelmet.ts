import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#9aa5b1', EDGE = '#46505c', PLUME = '#c8323c', PLUME_EDGE = '#6e1520';

/**
 * Ritterhelm aus Stahl mit hochgeklapptem Visier und Federbusch, in Dreiviertelansicht: Visier und Gesichtsausschnitt
 * liegen vorne (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), hinten reicht der Wangen- und Nackenschutz tiefer.
 * Die Unterkante folgt der Kopfform; die Augen bleiben frei.
 */
export const knighthelmet: SkinPart = {
  id: 'knighthelmet',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    // Federbusch auf dem Scheitel, nach hinten geweht
    for (const a of [-0.75, -0.4, -0.05]) {
      ctx.save(); ctx.translate(-2, -22); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-7, -5, -5, -16, 0, -19); ctx.bezierCurveTo(5, -16, 7, -5, 0, 0); ctx.closePath();
      fillStroke(ctx, PLUME, PLUME_EDGE);
      ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0, -16); ctx.stroke();
      ctx.restore();
    }
    // Glocke: vorne Stirnkante über den Augen, hinten Wangen- und Nackenschutz entlang der Kopfform
    ctx.beginPath(); ctx.moveTo(-26, 15); ctx.lineTo(-27, 0); ctx.bezierCurveTo(-27, -17, -14, -24, -1, -24);
    ctx.bezierCurveTo(13, -24, 25, -16, 25, -2); ctx.lineTo(25, 11); ctx.quadraticCurveTo(12, 8, 0, 11);
    ctx.bezierCurveTo(-5, 12, -8, 16, -13, 16); ctx.quadraticCurveTo(-20, 16.5, -26, 15); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Kamm
    ctx.beginPath(); ctx.moveTo(-1, -24); ctx.quadraticCurveTo(-3, -18, -4, -12); ctx.stroke();
    // Hochgeklapptes Visier vorne mit Sehschlitzen
    ctx.beginPath(); ctx.moveTo(-3, 5); ctx.lineTo(-2, -7); ctx.quadraticCurveTo(13, -15, 26, -7); ctx.lineTo(26, 4);
    ctx.quadraticCurveTo(12, 0, -3, 5); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(4, -4); ctx.quadraticCurveTo(9, -6, 13, -6.5); ctx.moveTo(16, -6.5); ctx.quadraticCurveTo(20, -6, 24, -4); ctx.stroke();
    // Niete am Visiergelenk (hinten sichtbar)
    ctx.fillStyle = edge; ctx.beginPath(); ctx.arc(-3, -1, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
