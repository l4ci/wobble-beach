import type { HeadShape } from './types';

const A0 = Math.PI + 0.25, A1 = Math.PI * 2 - 0.25;   // head arc as in the body path

const plain: HeadShape = {
  id: 'plain',
  arc(ctx, ux, uy, r) { ctx.arc(ux, uy, r, A0, A1); },
};

// Two bumps: apex at x = ±8 around the head centre, 6 px above the circle.
// Continuity: the bumps must not overlap, i.e. asin(BUMP_X / r) > BUMP_HALF
// (else the arc angles would run backwards). With the values below this holds for r < BUMP_X / sin(BUMP_HALF) ≈ 28.9.
const BUMP_X = 8, BUMP_H = 6, BUMP_HALF = 0.28;   // half bump width as an angle

const bumps: HeadShape = {
  id: 'bumps',
  arc(ctx, ux, uy, r) {
    const pt = (a: number, rr: number) => [ux + Math.cos(a) * rr, uy + Math.sin(a) * rr] as const;
    let from = A0;
    for (const side of [-1, 1]) {
      const apex = Math.PI * 1.5 + side * Math.asin(BUMP_X / r);
      const a0 = apex - BUMP_HALF, a1 = apex + BUMP_HALF;
      ctx.arc(ux, uy, r, from, a0);
      // Quadratic with apex (t = .5) exactly at r + BUMP_H: C = 2·apex − chord midpoint
      const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r), [px, py] = pt(apex, r + BUMP_H);
      ctx.quadraticCurveTo(2 * px - (x0 + x1) / 2, 2 * py - (y0 + y1) / 2, x1, y1);
      from = a1;
    }
    ctx.arc(ux, uy, r, from, A1);
  },
};

// Five separated radial spikes. Cubic handles follow the circle tangent at each
// root, so only the apex has a corner. The low crown fits beneath closed hats.
const spiky: HeadShape = {
  id: 'spiky',
  arc(ctx, ux, uy, r) {
    const point = (a: number, radius = r) => [ux + Math.cos(a) * radius, uy + Math.sin(a) * radius] as const;
    let from = A0;
    for (let i = -2; i <= 2; i++) {
      const a = Math.PI * 1.5 + i * 0.35, start = a - 0.15, end = a + 0.15;
      const [x0, y0] = point(start), [x1, y1] = point(end), [px, py] = point(a, r + 3);
      ctx.arc(ux, uy, r, from, start);
      ctx.bezierCurveTo(x0 - Math.sin(start) * 1.4, y0 + Math.cos(start) * 1.4,
        px - Math.cos(a) * 2 + Math.sin(a) * 0.8, py - Math.sin(a) * 2 - Math.cos(a) * 0.8, px, py);
      ctx.bezierCurveTo(px - Math.cos(a) * 2 - Math.sin(a) * 0.8, py - Math.sin(a) * 2 + Math.cos(a) * 0.8,
        x1 + Math.sin(end) * 1.4, y1 - Math.cos(end) * 1.4, x1, y1);
      from = end;
    }
    ctx.arc(ux, uy, r, from, A1);
  },
};

/** Retain the circular temples so the flanks, glasses and hat anchors meet as before.
 * Draw the crown in a 23-unit frame, starting and ending at the 45 degree marks. */
function crown(id: string, draw: (ctx: CanvasRenderingContext2D, edge: number) => void): HeadShape {
  return {
    id,
    arc(ctx, ux, uy, r) {
      ctx.arc(ux, uy, r, A0, Math.PI * 1.25);
      ctx.save();
      ctx.translate(ux, uy); ctx.scale(r / 23, r / 23);
      draw(ctx, 23 * Math.SQRT1_2);
      ctx.restore();
      ctx.arc(ux, uy, r, Math.PI * 1.75, A1);
    },
  };
}

const flathead = crown('flathead', (ctx, edge) => {
  ctx.quadraticCurveTo(-13, -20.5, -9, -20.5);
  ctx.lineTo(9, -20.5);
  ctx.quadraticCurveTo(13, -20.5, edge, -edge);
});

const wavehead = crown('wavehead', (ctx, edge) => {
  ctx.bezierCurveTo(-11, -23, -5, -28, 7, -27);
  ctx.quadraticCurveTo(2, -25, 3, -21);
  ctx.quadraticCurveTo(10, -23, edge, -edge);
});

const scallophead = crown('scallophead', (ctx, edge) => {
  ctx.quadraticCurveTo(-15, -25, -7, -21);
  ctx.bezierCurveTo(-5, -29, 5, -29, 7, -21);
  ctx.quadraticCurveTo(15, -25, edge, -edge);
});

export const HEAD_SHAPES: Record<string, HeadShape> = { plain, bumps, spiky, flathead, wavehead, scallophead };
