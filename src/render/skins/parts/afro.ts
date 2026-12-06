import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Cloud outline: arcs along the ellipse (cx, cy, rx, ry) from angle a0 to a1 (radians, y down); each arc bulges outward by `bump`. */
function puff(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number, bump: number): void {
  const at = (a: number, d: number): [number, number] => [cx + (rx + d) * Math.cos(a), cy + (ry + d) * Math.sin(a)];
  for (let i = 1; i <= n; i++) {
    const [qx, qy] = at(a0 + (a1 - a0) * (i - 0.5) / n, 2 * bump), [x, y] = at(a0 + (a1 - a0) * i / n, 0);
    ctx.quadraticCurveTo(qx, qy, x, y);
  }
}

/**
 * Afro in three-quarter view: a round, cloudy crown of hair sticks out far to the side and back (−x) and reaches low
 * over the back of the head; at the front (+x, facing side via `facing`) it ends as a hairline above the forehead, the
 * eyes stay clear. Height stays inside the hair frame so hats still cover the hair.
 */
export const afro: SkinPart = {
  id: 'afro',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    ctx.beginPath(); ctx.moveTo(24, 11);
    puff(ctx, -3, 9, 27.5, 18, 0.1, -Math.PI - 0.55, 11, 1.6);
    ctx.quadraticCurveTo(-30, 26, -20, 30);                                // back of head
    ctx.quadraticCurveTo(-10, 26, -8, 18);                                 // sideburns behind the rear eye
    ctx.quadraticCurveTo(-6, 5, 6, 4); ctx.quadraticCurveTo(17, 3, 24, 11); // hairline above the forehead
    ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2;                                                   // curls
    for (const [x, y] of [[-18, -1], [-6, -5], [6, -3], [-24, 12], [-12, 8], [15, -1], [-20, 22]] as const) {
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0.4, Math.PI * 1.6); ctx.stroke();
    }
    ctx.restore();
  },
};
