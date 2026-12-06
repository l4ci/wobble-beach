import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { HEAD_SHAPES } from '../head-shapes';

/** Head circle at the crown anchor (centre, radius) and the combed strands on it: radius, back angle, front angle (from the crown). */
const HEAD_Y = 23;
const STRANDS = [[24, -1.05, 0.85], [20.5, -1.08, 0.88], [17, -1.1, 0.88]] as const;

/**
 * Comb-over bald head in three-quarter view: a fringe of hair lies at the back (−x) of the head;
 * three thin strands are combed from the fringe across the bald top to the front (+x, facing side via `facing`) and
 * follow the curve of the head. The eyes stay clear.
 */
export const combover: SkinPart = {
  id: 'combover',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  headShape: HEAD_SHAPES.plain,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    // fringe of hair at the back of the head
    ctx.beginPath(); ctx.moveTo(-19, 5);
    ctx.bezierCurveTo(-26, 7, -27, 20, -22, 28);
    ctx.quadraticCurveTo(-17, 26, -16, 19); ctx.quadraticCurveTo(-15, 10, -19, 5); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // combed strands across the top
    for (const [r, a0, a1] of STRANDS) {
      ctx.beginPath(); ctx.arc(0, HEAD_Y, r, -Math.PI / 2 + a0, -Math.PI / 2 + a1);
      ctx.lineWidth = 4.4; ctx.strokeStyle = edge; ctx.stroke();
      ctx.lineWidth = 2.2; ctx.strokeStyle = fill; ctx.stroke();
    }
    ctx.restore();
  },
};
