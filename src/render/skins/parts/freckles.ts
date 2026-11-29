import type { SkinPart } from '../types';

/**
 * Approved V3: three widely spaced dots on each cheek, below the eye line.
 * Coordinates and radii are world pixels before body deformation.
 */
const FILL = '#6a2408';

const DOTS: readonly (readonly [number, number, number])[] = [
  [4.5, 8.5, 0.96], [13.5, 6.5, 1.2], [20, 15, 1.4],
];

export const freckles: SkinPart = {
  id: 'freckles',
  anchor: 'eye-line', swatch: FILL,
  clipToBody: true,
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    // Keep the accepted radii and lower offset. Only centres compress under
    // narrowing and tilt, so the body clip never cuts a dot in the tested poses.
    const ratio = (f.bodyScale?.x ?? f.scale) / f.scale;
    const spread = Math.min(1, ratio * ratio) * (1 - Math.min(0.25, Math.abs(f.rot) * 1.2));
    ctx.translate(-9 * f.facing * Math.min(1, ratio), 2.4); ctx.scale(0.8, 0.8);
    ctx.fillStyle = f.tint?.fill ?? FILL;
    for (const s of [-1, 1]) for (const [x, y, r] of DOTS) { ctx.beginPath(); ctx.arc(s * x / 0.8 * spread, (y - 2.4) / 0.8, r / 0.8, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
