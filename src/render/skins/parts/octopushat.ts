import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#e8628a', EDGE = '#7a1f3d', SUCKER = '#f8c6d4', EYE = '#ffffff', PUPIL = '#1d1a20';

/** Fangarme an den Kopfseiten: Startpunkt, Kontrollpunkt, Ende, Kringel-Kontrollpunkt, Kringel-Ende. */
const ARMS = [
  [[-19, 4], [-28, 6], [-26, 12], [-24, 15], [-20, 12.5]],
  [[-12, 7], [-16, 10], [-14, 13], [-12, 15], [-10, 12.5]],
  [[15, 5], [22, 5.5], [22, 8.5], [22, 11], [18.5, 10]],
] as const;

/**
 * Krakenhut in Dreiviertelansicht: der Mantel liegt als Kuppel auf dem Scheitel, die Krakenaugen sitzen vorne
 * (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`). Die Fangarme hängen an den Kopfseiten herab, hinten länger,
 * vorne kurz über der Schläfe eingerollt; das Gesicht bleibt frei.
 */
export const octopushat: SkinPart = {
  id: 'octopushat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-27, -29, 25, 18]);
    // Fangarme: dunkle Kontur, darüber die Armfarbe
    for (const [w, style] of [[6.4, edge], [3.8, fill]] as const) {
      ctx.lineWidth = w; ctx.strokeStyle = style;
      for (const [a, b, c, d, e] of ARMS) {
        ctx.beginPath(); ctx.moveTo(a[0], a[1]);
        ctx.quadraticCurveTo(b[0], b[1], c[0], c[1]); ctx.quadraticCurveTo(d[0], d[1], e[0], e[1]);
        ctx.stroke();
      }
    }
    // Saugnäpfe am langen hinteren Arm
    ctx.fillStyle = SUCKER;
    for (const [x, y] of [[-24.5, 8], [-25, 11.5], [-22, 13.8]] as const) { ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill(); }
    // Mantel: Kuppel auf dem Scheitel, hinten etwas tiefer
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-22, 8);
    ctx.bezierCurveTo(-26, -12, -12, -28, 2, -28);
    ctx.bezierCurveTo(17, -28, 25, -13, 21, 6);
    ctx.quadraticCurveTo(0, 2, -22, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Flecken auf der Kuppel
    ctx.fillStyle = edge;
    for (const [x, y, r] of [[-11, -16, 2.2], [-4, -22, 1.6], [-15, -6, 1.5]] as const) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    // Krakenaugen vorne, das vordere größer, Blick nach vorne
    for (const [x, y, r] of [[3, -7, 3.6], [13, -7, 4.4]] as const) {
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(x, y, r * 0.85, r, 0, 0, Math.PI * 2); fillStroke(ctx, EYE, edge);
      ctx.fillStyle = PUPIL; ctx.beginPath(); ctx.arc(x + r * 0.3, y + 0.5, r * 0.45, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },
};
