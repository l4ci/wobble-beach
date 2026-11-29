import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#ecbf52', EDGE = '#7a5418', KNOB = '#6b3f1d', SPOT = '#b86e2a', INNER = '#f6d9a4';

/**
 * Giraffenhörner in Dreiviertelansicht: ein Haarreif im Giraffenmuster läuft über den Scheitel bis an die Kopfseiten,
 * darauf zwei Ossikone mit dunklem Fellknauf und seitlich zwei kleine Ohren. Das vordere Horn sitzt zur Blickrichtung
 * versetzt (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), das hintere etwas kleiner. Die Augen bleiben frei.
 */
export const giraffehorns: SkinPart = {
  id: 'giraffehorns',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const fill = tintFill(ctx, f.tint, FILL, [-27, -24, 27, 12]);
    // Ohren an den Kopfseiten, leicht hängend: [Mitte x, Mitte y, Drehung]
    for (const [x, y, r] of [[-21, 1, -0.4], [20, 0, 0.4]] as const) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(r);
      ctx.beginPath(); ctx.ellipse(0, 0, 6.5, 3.2, 0, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
      ctx.fillStyle = INNER; ctx.beginPath(); ctx.ellipse(0, 0.4, 4, 1.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // Haarreif über den Scheitel, an den Seiten tief am Kopf
    const band = () => { ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke(); };
    ctx.strokeStyle = edge; ctx.lineWidth = 5; band();
    ctx.strokeStyle = fill; ctx.lineWidth = 3; band();
    // Ossikone: [x, Maßstab]; erst das hintere, dann das vordere
    for (const [x, k] of [[-7, 0.85], [9, 1]] as const) {
      ctx.save(); ctx.translate(x, 0); ctx.scale(k, k); ctx.lineWidth = 1.6 / k;
      ctx.beginPath(); ctx.moveTo(-4, 2); ctx.lineTo(-2.6, -14); ctx.lineTo(2.6, -14); ctx.lineTo(4, 2);
      ctx.quadraticCurveTo(0, 3.5, -4, 2); ctx.closePath();
      fillStroke(ctx, fill, edge);
      ctx.fillStyle = SPOT;
      ctx.beginPath(); ctx.ellipse(-0.6, -5, 1.6, 2.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(1.6, -10, 1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -16.5, 4.4, 0, Math.PI * 2); fillStroke(ctx, KNOB, edge);
      ctx.restore();
    }
    // Flecken auf dem Reif
    ctx.fillStyle = SPOT;
    for (const [x, y] of [[-16, 5], [-1, -0.5], [15, 4]] as const) { ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
