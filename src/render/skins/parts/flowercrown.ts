import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#ff8fc2', EDGE = '#b0457a', VINE = '#4f9a3a', VINE_EDGE = '#2a5a1e', CORE = '#ffd23f', CORE_EDGE = '#a8741a';

/** Ranke als Bogen über die Stirn: hinten tief an der Kopfseite, vorne (+x) über den Augen. */
const VINE_PATH = [[-23, 11], [-2, -1], [25, 8]] as const;
const onVine = (t: number): readonly [number, number] => {
  const [[x0, y0], [x1, y1], [x2, y2]] = VINE_PATH, u = 1 - t;
  return [u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2];
};

/**
 * Blumenkranz in Dreiviertelansicht: Ranke um den Kopf, hinten tief an der Kopfseite, mit fünf Blüten, die nach vorne
 * (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`) größer werden, und Blättern dazwischen. Die Augen bleiben frei.
 */
export const flowercrown: SkinPart = {
  id: 'flowercrown',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.2);
    const fill = tintFill(ctx, f.tint, FILL, [-27, -8, 31, 15]);
    // Ranke
    const [[x0, y0], [x1, y1], [x2, y2]] = VINE_PATH;
    ctx.strokeStyle = VINE_EDGE; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x1, y1, x2, y2); ctx.stroke();
    ctx.strokeStyle = VINE; ctx.lineWidth = 2.2; ctx.stroke();
    // Blätter zwischen den Blüten: [Kurvenstelle, Winkel]
    ctx.lineWidth = 1;
    for (const [t, a] of [[0.17, -2.4], [0.39, -1.9], [0.61, -1.24], [0.83, -0.74]] as const) {
      const [x, y] = onVine(t);
      ctx.save(); ctx.translate(x, y - 1.5); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(3.5, -3, 7, 0); ctx.quadraticCurveTo(3.5, 3, 0, 0); ctx.closePath();
      fillStroke(ctx, VINE, VINE_EDGE);
      ctx.restore();
    }
    // Blüten auf der Ranke: [Kurvenstelle, Radius], von hinten nach vorne größer
    for (const [t, r] of [[0.04, 4.4], [0.27, 5], [0.5, 5.6], [0.72, 6.3], [0.94, 5.6]] as const) {
      const [x, y] = onVine(t);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + i * Math.PI * 2 / 5;
        const px = x + Math.cos(a) * r * 0.55, py = y + Math.sin(a) * r * 0.55;
        ctx.moveTo(px + r * 0.45, py);
        ctx.arc(px, py, r * 0.45, 0, Math.PI * 2);
      }
      fillStroke(ctx, fill, edge);
      ctx.beginPath(); ctx.arc(x, y, r * 0.32, 0, Math.PI * 2);
      fillStroke(ctx, CORE, CORE_EDGE);
    }
    ctx.restore();
  },
};
