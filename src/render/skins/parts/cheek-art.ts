import type { PartFrame, SkinPart } from '../types';
import { dot, line, polygon } from '../../drawing-primitives';

const SUN = '#ffcb36', BOLT = '#ffe338', ZINC = '#fff9e6';

/** Follow the open cheek behind the eyes. Pull the centre inward on a stretch. */
function cheek(ctx: CanvasRenderingContext2D, f: PartFrame): void {
  ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
  const width = Math.min(1, (f.bodyScale?.x ?? f.scale) / f.scale);
  ctx.translate(-18.5 * width, 3.2); ctx.scale(width, 1);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
}

export const zincstripe: SkinPart = {
  id: 'zincstripe', anchor: 'eye-line', swatch: ZINC, clipToBody: true,
  draw(ctx, f) {
    cheek(ctx, f);
    for (const x of [-3.6, 0.6]) {
      line(ctx, x, -2.7, x + 3, 3.2, f.tint?.edge ?? '#97542a', 3.7);
      line(ctx, x, -2.7, x + 3, 3.2, f.tint?.fill ?? ZINC, 2.4);
    }
    ctx.restore();
  },
};

export const sunsticker: SkinPart = {
  id: 'sunsticker', anchor: 'eye-line', swatch: SUN, clipToBody: true,
  draw(ctx, f) {
    cheek(ctx, f);
    for (let i = 0; i < 8; i++) {
      line(ctx, 0, -3.2, 0, -4.7, '#aa3820', 1.65);
      ctx.rotate(Math.PI / 4);
    }
    dot(ctx, 0, 0, 3.3, SUN, '#fff8d8', 1);
    dot(ctx, -0.8, -1.1, 0.9, '#fff8d8');
    ctx.restore();
  },
};

export const cheekbolt: SkinPart = {
  id: 'cheekbolt', anchor: 'eye-line', swatch: BOLT, clipToBody: true,
  draw(ctx, f) {
    cheek(ctx, f);
    polygon(ctx, [-1, -6.5, 3.7, -6.5, 0.5, -2, 4, -2, -3, 5, -1.5, 0, -4.5, 0],
      f.tint?.fill ?? BOLT, f.tint?.edge ?? '#5a2455', 1.1);
    ctx.restore();
  },
};
