import type { HeadShape } from './types';

const A0 = Math.PI + 0.25, A1 = Math.PI * 2 - 0.25;   // Kopfbogen wie im Körperpfad

const plain: HeadShape = {
  id: 'plain',
  arc(ctx, ux, uy, r) { ctx.arc(ux, uy, r, A0, A1); },
};

// Zwei Noppen: Scheitel bei x = ±8 um die Kopfmitte, 6 px über dem Kreis.
// Stetigkeit: die Noppen dürfen sich nicht überlappen, d. h. asin(BUMP_X / r) > BUMP_HALF
// (sonst liefen die Bogenwinkel rückwärts). Mit den Werten unten gilt das für r < BUMP_X / sin(BUMP_HALF) ≈ 28,9.
const BUMP_X = 8, BUMP_H = 6, BUMP_HALF = 0.28;   // halbe Noppenbreite als Winkel

const bumps: HeadShape = {
  id: 'bumps',
  arc(ctx, ux, uy, r) {
    const pt = (a: number, rr: number) => [ux + Math.cos(a) * rr, uy + Math.sin(a) * rr] as const;
    let from = A0;
    for (const side of [-1, 1]) {
      const apex = Math.PI * 1.5 + side * Math.asin(BUMP_X / r);
      const a0 = apex - BUMP_HALF, a1 = apex + BUMP_HALF;
      ctx.arc(ux, uy, r, from, a0);
      // Quadratik mit Scheitel (t = .5) genau auf r + BUMP_H: C = 2·Scheitel − Sehnenmitte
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

export const HEAD_SHAPES: Record<string, HeadShape> = { plain, bumps, spiky };
