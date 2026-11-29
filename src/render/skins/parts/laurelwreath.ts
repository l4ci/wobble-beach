import type { SkinPart } from '../types';
import { beginHat } from './hat';

const FILL = '#7fae3a', EDGE = '#3f6418', GOLD = '#f4c64e', GOLD_EDGE = '#8a6015';

/** Kranzkurve (quadratisch): hinten tief an der Kopfseite, über den Scheitel, vorne an der Stirnseite. */
const P0 = [-23, 13] as const, PC = [-3, -15] as const, P2 = [22, 7] as const;
/** Kurvenparameter, an dem sich die Spitzen vorne treffen (x ≈ +9, über den Augen). */
const T_FRONT = 0.72;

/** Punkt und Steigungswinkel auf der Kranzkurve. */
const onWreath = (t: number): [number, number, number] => {
  const u = 1 - t;
  const x = u * u * P0[0] + 2 * u * t * PC[0] + t * t * P2[0], y = u * u * P0[1] + 2 * u * t * PC[1] + t * t * P2[1];
  const dx = 2 * u * (PC[0] - P0[0]) + 2 * t * (P2[0] - PC[0]), dy = 2 * u * (PC[1] - P0[1]) + 2 * t * (P2[1] - PC[1]);
  return [x, y, Math.atan2(dy, dx)];
};

/**
 * Lorbeerkranz in Dreiviertelansicht: goldener Zweig um den Kopf mit grünen Blattpaaren; hinten liegt er tief an der
 * Kopfseite, die Spitzen mit den Goldbeeren treffen sich vorne über den Augen (+x auf Seite 0, −x auf Seite 1 über
 * `PartFrame.facing`). Die Augen bleiben frei.
 */
export const laurelwreath: SkinPart = {
  id: 'laurelwreath',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.4);
    // Zweig
    ctx.strokeStyle = GOLD_EDGE; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(P0[0], P0[1]); ctx.quadraticCurveTo(PC[0], PC[1], P2[0], P2[1]); ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 1.2; ctx.stroke();
    // Blattpaare, zum vorderen Treffpunkt geneigt
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      const t = (i + 0.5) / 10;
      if (Math.abs(t - T_FRONT) < 0.05) continue;
      const [x, y, a] = onWreath(t);
      const toFront = t < T_FRONT ? a : a + Math.PI;
      for (const side of [-1, 1]) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(toFront + side * 0.6);
        ctx.beginPath(); ctx.ellipse(4, 0, 4.6, 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
    // Goldbeeren an den Spitzen vorne
    ctx.fillStyle = GOLD; ctx.strokeStyle = GOLD_EDGE;
    const [fx, fy] = onWreath(T_FRONT);
    for (const dx of [-3, 3]) { ctx.beginPath(); ctx.arc(fx + dx, fy - 3, 1.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  },
};
