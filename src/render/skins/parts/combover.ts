import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { HEAD_SHAPES } from '../head-shapes';

/** Kopfkreis am Scheitelanker (Mitte, Radius) und die gekämmten Strähnen darauf: Radius, Winkel hinten, Winkel vorne (ab Scheitel). */
const HEAD_Y = 23;
const STRANDS = [[24, -1.05, 0.85], [20.5, -1.08, 0.88], [17, -1.1, 0.88]] as const;

/**
 * Überkämmte Glatze in Dreiviertelansicht: ein Haarkranz liegt hinten (−x) am Hinterkopf;
 * drei dünne Strähnen sind vom Kranz quer über die kahle Kuppe nach vorne (+x, Blickseite über `facing`) gekämmt und
 * folgen der Kopfrundung. Die Augen bleiben frei.
 */
export const combover: SkinPart = {
  id: 'combover',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  headShape: HEAD_SHAPES.plain,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    // Haarkranz am Hinterkopf
    ctx.beginPath(); ctx.moveTo(-19, 5);
    ctx.bezierCurveTo(-26, 7, -27, 20, -22, 28);
    ctx.quadraticCurveTo(-17, 26, -16, 19); ctx.quadraticCurveTo(-15, 10, -19, 5); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Gekämmte Strähnen über die Kuppe
    for (const [r, a0, a1] of STRANDS) {
      ctx.beginPath(); ctx.arc(0, HEAD_Y, r, -Math.PI / 2 + a0, -Math.PI / 2 + a1);
      ctx.lineWidth = 4.4; ctx.strokeStyle = edge; ctx.stroke();
      ctx.lineWidth = 2.2; ctx.strokeStyle = fill; ctx.stroke();
    }
    ctx.restore();
  },
};
