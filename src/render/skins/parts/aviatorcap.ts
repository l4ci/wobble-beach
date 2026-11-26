import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#8a5a2b', EDGE = '#3e2612', STRAP = '#3a2a1c', RIM = '#c9a14a', RIM_EDGE = '#6b4f17', GLASS = '#9fd3e6', SHINE = '#ffffff';

/**
 * Lederne Fliegerhaube mit Ohrenklappe und hochgeschobener Fliegerbrille, in Dreiviertelansicht: die Brille sitzt vorne
 * über den Augen (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), die sichtbare Ohrenklappe hängt hinten an der
 * Kopfseite. Haube und Klappe liegen eng am Kopf; die Augen bleiben frei.
 */
export const aviatorcap: SkinPart = {
  id: 'aviatorcap',
  anchor: 'head-top',
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    ctx.translate(0, 3);
    // Haube, hinten tiefer als vorne
    ctx.beginPath(); ctx.moveTo(-24, 11); ctx.bezierCurveTo(-26, -9, -12, -14, 1, -14); ctx.bezierCurveTo(15, -14, 25, -8, 25, 7);
    ctx.quadraticCurveTo(23, 6.75, 20, 5.75); ctx.quadraticCurveTo(9, -6, -6, 6); ctx.quadraticCurveTo(-15, 12, -24, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(1, -14); ctx.quadraticCurveTo(-1, -10, -2, -6); ctx.moveTo(-13, -11); ctx.quadraticCurveTo(-17, -4, -18, 4); ctx.stroke();
    // Ohrenklappe an der Kopfseite
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-10, 6); ctx.lineTo(-18, 5); ctx.quadraticCurveTo(-21, 11, -16, 14); ctx.quadraticCurveTo(-9, 14.5, -10, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-12, 8); ctx.quadraticCurveTo(-17, 8, -15, 12); ctx.stroke();
    // Brillenband
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-24, 2); ctx.quadraticCurveTo(0, -8, 25, -1); ctx.lineTo(25, 2.5); ctx.quadraticCurveTo(0, -4.5, -24, 5.5); ctx.closePath();
    fillStroke(ctx, STRAP, STRAP);
    // Fliegerbrille vorne; das vordere Glas ist verkürzt
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(8, -5); ctx.lineTo(12, -5); ctx.strokeStyle = RIM_EDGE; ctx.stroke();
    for (const [x, rx] of [[2.5, 6], [17, 4.6]] as const) {
      ctx.beginPath(); ctx.ellipse(x, -5, rx, 6, 0, 0, Math.PI * 2); fillStroke(ctx, RIM, RIM_EDGE);
      ctx.beginPath(); ctx.ellipse(x, -5, rx - 2, 4, 0, 0, Math.PI * 2); fillStroke(ctx, GLASS, RIM_EDGE);
      ctx.strokeStyle = SHINE; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.ellipse(x, -5, (rx - 2) * 0.6, 2.4, 0, Math.PI * 1.1, Math.PI * 1.5); ctx.stroke(); ctx.lineWidth = 1.4;
    }
    ctx.restore();
  },
};
