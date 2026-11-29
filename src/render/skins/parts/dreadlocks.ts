import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Locken als dicke Stränge: Ansatz (x, y), Kontrollpunkt, Ende, Breite. Nur hinten (−x): vorne würde eine Locke das vordere Auge verdecken. */
const LOCKS = [
  [-22, 3, -30, 10, -31, 21, 4.6],
  [-19, 6, -27, 16, -26, 33, 4.8],
  [-14, 8, -19, 18, -18, 34, 4.8],
  [-9, 9, -11, 18, -10, 29, 4.6],
] as const;

/** Punkt auf der quadratischen Kurve a → c → b bei t. */
function on(a: number, c: number, b: number, t: number): number {
  return (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * b;
}

/**
 * Dreadlocks in Dreiviertelansicht: eine Haarkappe mit kurzem Pony, darunter dicke, gerillte Locken, die hinten (−x)
 * lang über Hinterkopf und Nacken fallen; vorne (+x, Blickseite über `facing`) liegt nur der Pony. Die Augen bleiben frei.
 */
export const dreadlocks: SkinPart = {
  id: 'dreadlocks',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    for (const [x0, y0, cx, cy, x1, y1, w] of LOCKS) {
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.lineWidth = w + 2.4; ctx.strokeStyle = edge; ctx.stroke();
      ctx.lineWidth = w; ctx.strokeStyle = fill; ctx.stroke();
      ctx.lineWidth = 1.1; ctx.strokeStyle = edge;                          // Rillen quer zum Strang
      for (const t of [0.45, 0.75]) {
        const x = on(x0, cx, x1, t), y = on(y0, cy, y1, t);
        ctx.beginPath(); ctx.moveTo(x - w * 0.4, y - 0.6); ctx.lineTo(x + w * 0.4, y + 0.6); ctx.stroke();
      }
    }
    ctx.lineWidth = 1.6;
    // Haarkappe mit kurzem, gewelltem Pony
    ctx.beginPath(); ctx.moveTo(-22, 13);
    ctx.bezierCurveTo(-25, -4, -10, -9, 0, -8); ctx.bezierCurveTo(10, -9, 25, -4, 22, 9);
    ctx.quadraticCurveTo(19, 7, 16, 4); ctx.quadraticCurveTo(13, 7, 9, 3); ctx.quadraticCurveTo(5, 6, 1, 3);
    ctx.quadraticCurveTo(-12, 3, -22, 13); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.1;                                                     // Strangansätze auf der Kappe
    ctx.beginPath();
    for (const [x0, y0, x1, y1] of [[-14, -5, -18, 4], [-4, -6, -8, 4], [6, -6, 4, 2], [15, -4, 16, 3]] as const) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); }
    ctx.stroke();
    ctx.restore();
  },
};
