import type { SkinPart } from '../types';

/**
 * Lose Wangenpunkte unter der Augenlinie. Die Abstände folgen der Körperbreite;
 * der gemeinsame Körper-Clip bleibt nur als Sicherheitsnetz.
 */
const DOTS: readonly (readonly [number, number, number])[] = [
  [3.5, 7.5, 1.2], [10, 4.25, 1.5], [15, 9.625, 1.75], [16.25, 6, 1.25],
  [18.75, 11, 1.3], [20, 5.5, 1.5], [20.375, 8.25, 1.5], [6.5, 5.875, 1.1],
];

export const freckles: SkinPart = {
  id: 'freckles',
  anchor: 'eye-line',
  clipToBody: true,
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    // Keep the accepted dot radii. Only their centres follow a narrowing body;
    // the facing offset brings the cheek scatter back inside the head silhouette.
    const spread = Math.min(1, (f.bodyScale?.x ?? f.scale) / f.scale);
    ctx.translate(-7.5 * f.facing * spread, 2.4); ctx.scale(0.8, 0.8);
    ctx.fillStyle = f.tint?.fill ?? '#6a2408';
    for (const s of [-1, 1]) for (const [x, y, r] of DOTS) { ctx.beginPath(); ctx.arc(s * x * spread, y, r, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
