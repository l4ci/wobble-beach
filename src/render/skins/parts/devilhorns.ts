import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#d8322f', EDGE = '#6e1210', BAND = '#2a2630';

/**
 * Teufelshörner in Dreiviertelansicht: ein schmaler Haarreif läuft über den Scheitel bis an die Kopfseiten, das vordere
 * Horn sitzt zur Blickrichtung versetzt (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), das hintere etwas
 * kleiner. Die Augen bleiben frei.
 */
export const devilhorns: SkinPart = {
  id: 'devilhorns',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const fill = tintFill(ctx, f.tint, FILL, [-24, -21, 24, 12]);
    // Haarreif über den Scheitel, an den Seiten tief am Kopf
    ctx.strokeStyle = BAND; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    // Hörner auf dem Reif: [x, Spiegel, Maßstab]; erst das hintere, dann das vordere
    for (const [x, side, k] of [[-9, -1, 0.85], [11, 1, 1]] as const) {
      ctx.save(); ctx.translate(x, 1); ctx.scale(side * k, k);
      // Horn: schmale Sichel, die Spitze nach innen gebogen
      ctx.lineWidth = 1.6 / k; ctx.strokeStyle = edge;
      ctx.beginPath(); ctx.moveTo(-4.5, 1);
      ctx.bezierCurveTo(-2.5, -8, 2.5, -12, 0.5, -21);
      ctx.bezierCurveTo(7.5, -16, 9.5, -7, 4.5, 2);
      ctx.quadraticCurveTo(0, 0, -4.5, 1); ctx.closePath();
      fillStroke(ctx, fill, edge);
      // Glanzstrich
      ctx.lineWidth = 1 / k;
      ctx.beginPath(); ctx.moveTo(1, -1); ctx.quadraticCurveTo(5.5, -8, 2.5, -16); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  },
};
