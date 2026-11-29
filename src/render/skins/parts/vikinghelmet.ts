import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#9aa5b1', EDGE = '#46505c', HORN = '#efe2c2', HORN_EDGE = '#7d6a45', BAND = '#b07a3a', BAND_EDGE = '#5c3a14';

/**
 * Wikingerhelm in Dreiviertelansicht: Stahlkuppel mit Bronzeband und Nieten, zwei nach oben geschwungene Hörner; der
 * Mittelgrat liegt zur Blickseite versetzt (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), das vordere Horn ist
 * verkürzt. Ohne Nasenschutz; der Helm sitzt auf dem Kopf, hinten tiefer als vorne, die Augen bleiben frei.
 */
export const vikinghelmet: SkinPart = {
  id: 'vikinghelmet',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    // Hörner: hinten voll, vorne verkürzt; von der Kuppelseite nach außen und oben gebogen
    for (const [s, k] of [[-1, 1], [1, 0.8]] as const) {
      ctx.save(); ctx.translate(s * 19, -4); ctx.scale(k, 1);
      ctx.beginPath(); ctx.moveTo(0, 3); ctx.bezierCurveTo(s * 16, 1, s * 23, -11, s * 21, -29);
      ctx.bezierCurveTo(s * 15, -17, s * 9, -9, -s * 1, -9); ctx.closePath();
      fillStroke(ctx, HORN, HORN_EDGE);
      ctx.lineWidth = 1.2; ctx.beginPath();
      ctx.moveTo(s * 8, 1); ctx.lineTo(s * 6, -7); ctx.moveTo(s * 15, -4); ctx.lineTo(s * 11, -12);
      ctx.stroke();
      ctx.restore();
    }
    // Kuppel: Unterkante hinten tiefer
    ctx.beginPath(); ctx.moveTo(-25, 13); ctx.bezierCurveTo(-27, -12, -12, -23, 1, -23); ctx.bezierCurveTo(14, -23, 26, -13, 25, 9);
    ctx.quadraticCurveTo(10, 4, -5, 8); ctx.quadraticCurveTo(-16, 12, -25, 13); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Mittelgrat aus Bronze, zur Blickseite versetzt
    ctx.beginPath(); ctx.moveTo(1, -23); ctx.quadraticCurveTo(7, -10, 8, 4); ctx.lineTo(14, 3.5); ctx.quadraticCurveTo(12, -11, 7, -22.5); ctx.closePath();
    fillStroke(ctx, BAND, BAND_EDGE);
    // Stirnband entlang der Unterkante
    ctx.beginPath(); ctx.moveTo(-26, 7); ctx.quadraticCurveTo(-15, 6, -5, 2); ctx.quadraticCurveTo(10, -2, 26, 3); ctx.lineTo(25, 9);
    ctx.quadraticCurveTo(10, 4, -5, 8); ctx.quadraticCurveTo(-16, 12, -25, 13); ctx.closePath();
    fillStroke(ctx, BAND, BAND_EDGE);
    // Nieten
    ctx.fillStyle = BAND_EDGE;
    for (const [x, y] of [[-20, 9.3], [-12, 7.6], [-3, 4.8], [17, 3.3], [22, 4.3]] as const) { ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
