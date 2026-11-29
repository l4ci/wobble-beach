import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2a2630', EDGE = '#0d0b12', INNER = '#f39ab8', INNER_EDGE = '#a8506c';

/**
 * Katzenohren in Dreiviertelansicht: ein Haarreif läuft über den Scheitel bis an die Kopfseiten; das vordere Ohr sitzt
 * zur Blickrichtung versetzt (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), das hintere etwas kleiner.
 * Rosa Innenseiten; die Augen bleiben frei.
 */
export const catears: SkinPart = {
  id: 'catears',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const fill = tintFill(ctx, f.tint, FILL, [-24, -22, 24, 12]);
    // Haarreif über den Scheitel, an den Seiten tief am Kopf
    ctx.strokeStyle = fill; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    // Ohren auf dem Reif: [x, Spiegel, Maßstab]; erst das hintere, dann das vordere
    for (const [x, side, k] of [[-8, -1, 0.85], [10, 1, 1]] as const) {
      ctx.save(); ctx.translate(x, 1); ctx.scale(side * k, k);
      // Ohr
      ctx.lineWidth = 1.6 / k;
      ctx.beginPath(); ctx.moveTo(-8, 1);
      ctx.quadraticCurveTo(-4, -13, 3, -22);
      ctx.quadraticCurveTo(7, -11, 8, 3);
      ctx.quadraticCurveTo(0, -1, -8, 1); ctx.closePath();
      fillStroke(ctx, fill, edge);
      // Innenseite
      ctx.lineWidth = 1 / k;
      ctx.beginPath(); ctx.moveTo(-4, -0.5);
      ctx.quadraticCurveTo(-1, -10, 2.5, -15);
      ctx.quadraticCurveTo(4.5, -7, 4.5, 0.5);
      ctx.quadraticCurveTo(0, -1.5, -4, -0.5); ctx.closePath();
      fillStroke(ctx, INNER, INNER_EDGE);
      ctx.restore();
    }
    ctx.restore();
  },
};
