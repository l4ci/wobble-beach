import type { SkinPart } from '../types';

const FILL = '#ffc83d', GLINT = '#ffffff';

function star(ctx: CanvasRenderingContext2D, cx: number, fill: string, edge: string): void {
  const cy = -1, R = 9, r = 4.2;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r : R;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad * 0.95;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = edge; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - 2.5, -3); ctx.lineTo(cx - 0.5, -4.5);
  ctx.strokeStyle = GLINT; ctx.lineWidth = 1.2; ctx.stroke();
}

/** Star glasses at the eye-line anchor; two five-pointed star lenses in the variant colour, bridge, temple to the back via `facing`. */
export const starglasses: SkinPart = {
  id: 'starglasses',
  anchor: 'eye-line', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? '#a8741a';
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-1, -3); ctx.lineTo(1, -3); ctx.strokeStyle = edge; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-19, -4); ctx.lineTo(-23, -6); ctx.stroke();
    star(ctx, -10, fill, edge); star(ctx, 10, fill, edge);
    ctx.restore();
  },
};
