import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f4f1f4', EDGE = '#8f8792', INNER = '#f7a8c4', INNER_EDGE = '#c46b8c';
const BAND = '#f27aa6', BAND_EDGE = '#a83c66';

/**
 * Hasenohren zu Ostern: rosa Haarreif über den Scheitel bis an die Kopfseiten, darauf zwei lange weiße Ohren mit rosa
 * Innenseite. Das vordere Ohr steht zur Blickrichtung (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`) und
 * knickt oben leicht nach vorn, das hintere ist etwas kleiner. Die Augen bleiben frei.
 */
export const bunnyears: SkinPart = {
  id: 'bunnyears',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    // Ohren auf dem Reif: [x, Neigung, Maßstab, Knick]; erst das hintere, dann das vordere
    for (const [x, tilt, k, bend] of [[-7, -0.2, 0.86, 0], [8, 0.12, 1, 1]] as const) {
      ctx.save(); ctx.translate(x, 2); ctx.rotate(tilt); ctx.scale(k, k);
      ctx.lineWidth = 1.6 / k;
      // Ohr: schmal am Reif, bauchig in der Mitte, Spitze oben (vorderes Ohr knickt nach vorn)
      ctx.beginPath(); ctx.moveTo(-5, 0);
      ctx.bezierCurveTo(-10, -14, -9, -30, -3 + bend * 2, -37 + bend * 2);
      ctx.quadraticCurveTo(2 + bend * 6, -40 + bend * 3, 5 + bend * 3, -31);
      ctx.bezierCurveTo(9, -20, 7, -8, 5, 0);
      ctx.quadraticCurveTo(0, 2, -5, 0); ctx.closePath();
      fillStroke(ctx, fill, edge);
      // Innenseite
      ctx.lineWidth = 1 / k;
      ctx.beginPath(); ctx.moveTo(-2, -3);
      ctx.bezierCurveTo(-5, -14, -5, -26, -1 + bend, -32 + bend);
      ctx.quadraticCurveTo(2 + bend * 3, -32 + bend * 2, 3 + bend, -26);
      ctx.bezierCurveTo(5, -16, 4, -8, 2, -3);
      ctx.quadraticCurveTo(0, -2, -2, -3); ctx.closePath();
      fillStroke(ctx, INNER, INNER_EDGE);
      ctx.restore();
    }
    // Haarreif über den Scheitel, an den Seiten tief am Kopf
    ctx.lineWidth = 4.4; ctx.strokeStyle = BAND_EDGE;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    ctx.lineWidth = 2.6; ctx.strokeStyle = BAND;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    ctx.restore();
  },
};
