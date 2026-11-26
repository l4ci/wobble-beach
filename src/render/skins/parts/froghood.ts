import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#5cb34a', EDGE = '#265a1c', EYE = '#ffffff', PUPIL = '#1d1a20', CHEEK = '#f39ab8';

/** Glubschaugen: [x, y, Radius]; das hintere zuerst, das vordere größer. */
const EYES = [[-7, -13, 6.5], [11, -12.5, 7.5]] as const;

/**
 * Froschkapuze in Dreiviertelansicht: die Kapuze liegt eng auf Scheitel und Kopfseiten und reicht hinten tiefer; die
 * Gesichtsöffnung, das breite Froschmaul und das größere Glubschauge sitzen vorne (+x auf Seite 0, −x auf Seite 1 über
 * `PartFrame.facing`). Das Gesicht bleibt frei.
 */
export const froghood: SkinPart = {
  id: 'froghood',
  anchor: 'head-top',
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    ctx.translate(0, 3);
    const fill = tintFill(ctx, f.tint, FILL, [-27, -21, 27, 15]);
    // Glubschaugen hinter der Kuppel
    for (const [x, y, r] of EYES) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); fillStroke(ctx, fill, edge); }
    // Kapuze: Kuppel eng am Kopf, hinten tief, vorne die Gesichtsöffnung über der Stirn
    ctx.beginPath(); ctx.moveTo(-24, 14);
    ctx.bezierCurveTo(-28, -6, -12, -12, 3, -12);
    ctx.bezierCurveTo(18, -12, 27, -4, 26, 8);
    ctx.quadraticCurveTo(23, 6.5, 20, 5.5); ctx.quadraticCurveTo(9, -6, -6, 6);
    ctx.quadraticCurveTo(-14, 14, -24, 14); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Saum der Gesichtsöffnung
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(24.5, 4.5); ctx.quadraticCurveTo(10, -4, -4, 5); ctx.stroke();
    // Augäpfel mit Pupillen, Blick nach vorne
    for (const [x, y, r] of EYES) {
      ctx.beginPath(); ctx.arc(x, y - 1, r * 0.62, 0, Math.PI * 2);
      fillStroke(ctx, EYE, edge);
      ctx.fillStyle = PUPIL;
      ctx.beginPath(); ctx.ellipse(x + 1, y - 0.5, r * 0.35, r * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Froschmaul und Bäckchen vorne
    ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-3, -4); ctx.quadraticCurveTo(10, 1, 22, -4); ctx.stroke();
    ctx.fillStyle = CHEEK;
    ctx.beginPath(); ctx.ellipse(22.5, -1.5, 2.4, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-4, -2, 2, 1.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
