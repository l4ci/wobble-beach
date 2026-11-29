import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const BAND = '#3a3f4a', BAND_EDGE = '#15181e', RIM = '#9aa5b1', RIM_EDGE = '#46505c', GLASS = '#dff1fa', HOLE = '#2a2f38';

/**
 * Stirnspiegel des Arztes in Dreiviertelansicht: Stirnband rund um den Kopf, hinten tiefer als vorne, mit rundem Spiegel
 * über der Stirn zur Blickseite (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`); der Spiegel ist leicht verkürzt.
 * Das Band liegt auf dem Kopf; die Augen bleiben frei.
 */
export const headmirror: SkinPart = {
  id: 'headmirror',
  anchor: 'head-top', swatch: RIM,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // Stirnband
    ctx.beginPath(); ctx.moveTo(-23, 9); ctx.quadraticCurveTo(-2, 0, 22, 4);
    ctx.lineTo(23, 9.5); ctx.quadraticCurveTo(-2, 5, -23, 14.5); ctx.closePath();
    fillStroke(ctx, BAND, BAND_EDGE);
    // Halter
    ctx.lineWidth = 2.6; ctx.strokeStyle = RIM_EDGE;
    ctx.beginPath(); ctx.moveTo(12, 3.5); ctx.lineTo(12, -2); ctx.stroke();
    // Spiegel, leicht nach oben gekippt und zur Seite gedreht
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(12, -7, 8, 8.5, 0, 0, Math.PI * 2); fillStroke(ctx, RIM, RIM_EDGE);
    ctx.beginPath(); ctx.ellipse(12, -7, 5.4, 5.8, 0, 0, Math.PI * 2); fillStroke(ctx, GLASS, RIM_EDGE);
    ctx.fillStyle = HOLE; ctx.beginPath(); ctx.arc(12, -7, 1.6, 0, Math.PI * 2); ctx.fill();
    // Glanz
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(12, -7, 3.4, 4.2, 0, Math.PI * 1.1, Math.PI * 1.45); ctx.stroke();
    ctx.restore();
  },
};
