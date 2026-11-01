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

export const HEAD_SHAPES: Record<string, HeadShape> = { plain, bumps };
