import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FUR = '#f6f4ef', FUR_EDGE = '#5c5a60', BLACK = '#26242a', SHINE = '#ffffff';

/**
 * Pandakapuze in Dreiviertelansicht: weiße Kapuze eng auf Scheitel und Kopfseiten, hinten tiefer, mit runden schwarzen
 * Ohren; das kleine Pandagesicht und das größere Ohr sitzen vorne (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`).
 * Das Gesicht bleibt frei.
 */
export const pandahood: SkinPart = {
  id: 'pandahood',
  anchor: 'head-top',
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    ctx.translate(0, 3);
    // Ohren hinter der Kuppel: [x, y, Radius]
    for (const [x, y, r] of [[-14, -9, 6], [15, -10, 6.8]] as const) {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      fillStroke(ctx, BLACK, BLACK);
    }
    // Kapuze: Kuppel eng am Kopf, hinten tief, vorne die Gesichtsöffnung über der Stirn
    ctx.beginPath(); ctx.moveTo(-24, 14);
    ctx.bezierCurveTo(-28, -6, -12, -13, 3, -13);
    ctx.bezierCurveTo(18, -13, 27, -4, 26, 8);
    ctx.quadraticCurveTo(23, 6.5, 20, 5.5); ctx.quadraticCurveTo(9, -6, -6, 6);
    ctx.quadraticCurveTo(-14, 14, -24, 14); ctx.closePath();
    fillStroke(ctx, FUR, FUR_EDGE);
    // Saum der Gesichtsöffnung
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(24.5, 4.5); ctx.quadraticCurveTo(10, -4, -4, 5); ctx.stroke();
    // Augenflecken, Augen, Nase: das Pandagesicht nach vorne versetzt, das hintere Auge verkürzt
    ctx.fillStyle = BLACK;
    for (const [x, side, k] of [[4.5, -1, 0.8], [17, 1, 1]] as const) {
      ctx.save(); ctx.translate(x, -6); ctx.rotate(side * 0.5);
      ctx.beginPath(); ctx.ellipse(0, 0, 3.7 * k, 5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = SHINE; ctx.beginPath(); ctx.arc(x + 0.6, -7, 1.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = BLACK;
    }
    ctx.beginPath(); ctx.ellipse(12, -1.5, 2.2, 1.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
