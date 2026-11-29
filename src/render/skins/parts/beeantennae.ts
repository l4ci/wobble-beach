import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#ffd21f', EDGE = '#5c4a00', STALK = '#26221c';

/**
 * Bienenfühler in Dreiviertelansicht: schwarzer Haarreif quer über den Kopf, hinten tief an der Kopfseite; die zwei
 * geschwungenen Fühler mit gelben Kugeln stehen zur Blickseite versetzt (+x auf Seite 0, −x auf Seite 1 über
 * `PartFrame.facing`), der vordere neigt sich nach vorn. Die Augen bleiben frei.
 */
export const beeantennae: SkinPart = {
  id: 'beeantennae',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 2.6);
    // Fühler: hinterer kürzer und aufrechter, vorderer nach vorn geneigt
    const balls = [[-14, -26], [24, -27]] as const;
    ctx.strokeStyle = STALK;
    ctx.beginPath();
    ctx.moveTo(-4, 1); ctx.bezierCurveTo(-5, -10, -15, -12, -14, -22);
    ctx.moveTo(10, 2); ctx.bezierCurveTo(12, -10, 23, -13, 24, -23);
    ctx.stroke();
    // Kugeln
    ctx.lineWidth = 1.6;
    for (const [x, y] of balls) { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); fillStroke(ctx, fill, edge); }
    ctx.fillStyle = '#fff8d0';
    for (const [x, y] of balls) { ctx.beginPath(); ctx.arc(x - 1.6, y - 1.6, 1.4, 0, Math.PI * 2); ctx.fill(); }
    // Haarreif, der Kopfform folgend: hinten tiefer als vorne
    ctx.lineWidth = 5; ctx.strokeStyle = STALK;
    ctx.beginPath(); ctx.moveTo(-21, 13); ctx.quadraticCurveTo(-3, -12, 20, 9); ctx.stroke();
    ctx.restore();
  },
};
