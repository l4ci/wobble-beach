import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Spike ellipse at the crown anchor: centre, radii of the tuft tips, share of the tuft roots, angle range front top → back bottom. */
const CX = -4, CY = 14, RX = 29.5, RY = 23.5, ROOT = 0.8, A0 = -0.3, A1 = -1.5 * Math.PI + 0.35, TUFTS = 9;

const pt = (a: number, k: number): [number, number] => [CX + RX * k * Math.cos(a), CY + RY * k * Math.sin(a)];

/**
 * Spiky hair in three-quarter view: pointed, shaggy tufts stick out from the forehead over the crown down to the low
 * neck; the tips point back (−x); at the front (+x, facing side via `facing`) they end as a hairline above
 * the forehead. The eyes stay clear.
 */
export const spikyhair: SkinPart = {
  id: 'spikyhair',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    const step = (A1 - A0) / TUFTS;
    ctx.beginPath(); ctx.moveTo(...pt(A0, ROOT));
    for (let i = 0; i < TUFTS; i++) {
      const a = A0 + step * i;
      const [tx, ty] = pt(a + step * 0.75, 1), [cx, cy] = pt(a + step * 0.2, 1.02), [nx, ny] = pt(a + step, ROOT);
      ctx.quadraticCurveTo(cx, cy, tx, ty);     // tuft bulges outward, tip to the back
      ctx.quadraticCurveTo(...pt(a + step * 0.85, 0.88), nx, ny);
    }
    ctx.quadraticCurveTo(-11, 26, -8, 17);     // inner edge behind the rear eye
    ctx.quadraticCurveTo(-6, 7, 6, 5); ctx.quadraticCurveTo(14, 4, pt(A0, ROOT)[0], pt(A0, ROOT)[1]);
    ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2;                       // tufts: strokes from inside out
    ctx.beginPath();
    for (let i = 0; i < TUFTS; i++) {
      const a = A0 + step * (i + 0.5);
      ctx.moveTo(...pt(a, 0.55)); ctx.lineTo(...pt(a + step * 0.15, 0.78));
    }
    ctx.stroke();
    ctx.restore();
  },
};
