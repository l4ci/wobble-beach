import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f7f7f4', EDGE = '#6a6e76', BEAK = '#f5c21b', BEAK_EDGE = '#a37a06', SPOT = '#e0412f', EYE = '#1f1d22', SHINE = '#ffffff';

/**
 * Möwenkapuze in Dreiviertelansicht (#1733): weiße Kapuze eng auf Scheitel und Kopfseiten, hinten tiefer; vorne über der Stirn ragt der gelbe Schnabel mit rotem Fleck wie ein Schirm nach vorne, darüber das
 * schwarze Möwenauge (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`). Das Gesicht bleibt frei.
 */
export const seagullhood: SkinPart = {
  id: 'seagullhood',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    ctx.translate(0, 4);
    // Kapuze: Kuppel eng am Kopf, hinten tief, vorne die Gesichtsöffnung über der Stirn
    ctx.beginPath(); ctx.moveTo(-24, 14);
    ctx.bezierCurveTo(-28, -6, -12, -13, 3, -13);
    ctx.bezierCurveTo(18, -13, 27, -4, 26, 8);
    ctx.quadraticCurveTo(10, 3, -6, 8);
    ctx.quadraticCurveTo(-14, 14, -24, 14); ctx.closePath();
    fillStroke(ctx, FILL, EDGE);
    // Saum der Gesichtsöffnung
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(24.5, 4.5); ctx.quadraticCurveTo(10, 0, -4, 5); ctx.stroke();
    // Schnabel: kräftiger Oberschnabel mit Hakenspitze, kürzerer Unterschnabel mit rotem Fleck
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(16, -9);
    ctx.quadraticCurveTo(30, -10, 40, -3);
    ctx.quadraticCurveTo(43, 0, 40, 2.5);
    ctx.quadraticCurveTo(39, 0, 36, 0);
    ctx.lineTo(18, 0.5); ctx.closePath();
    fillStroke(ctx, BEAK, BEAK_EDGE);
    ctx.beginPath(); ctx.moveTo(18, 0.5);
    ctx.lineTo(35, 0.5);
    ctx.quadraticCurveTo(31, 6, 20, 5); ctx.closePath();
    fillStroke(ctx, BEAK, BEAK_EDGE);
    ctx.fillStyle = SPOT;
    ctx.beginPath(); ctx.ellipse(30, 2.4, 2.4, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    // Möwenauge über dem Schnabelansatz, mit weißem Ring
    ctx.beginPath(); ctx.arc(11, -8, 4, 0, Math.PI * 2);
    fillStroke(ctx, SHINE, EDGE);
    ctx.fillStyle = EYE;
    ctx.beginPath(); ctx.arc(12, -8, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = SHINE;
    ctx.beginPath(); ctx.arc(12.8, -8.8, 0.8, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
