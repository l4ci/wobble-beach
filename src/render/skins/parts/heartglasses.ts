import type { SkinPart } from '../types';

const FRAME = '#ff4d79', GLASS = '#ffe6ee', GLINT = '#ffffff';

function heart(ctx: CanvasRenderingContext2D, cx: number, frame: string): void {
  ctx.beginPath();
  ctx.moveTo(cx, 5);
  ctx.bezierCurveTo(cx - 12, -2, cx - 9, -10, cx - 4.5, -9);
  ctx.bezierCurveTo(cx - 2, -8.5, cx - 0.5, -7, cx, -5.5);
  ctx.bezierCurveTo(cx + 0.5, -7, cx + 2, -8.5, cx + 4.5, -9);
  ctx.bezierCurveTo(cx + 9, -10, cx + 12, -2, cx, 5);
  ctx.closePath();
  ctx.fillStyle = GLASS; ctx.fill();
  ctx.strokeStyle = frame; ctx.lineWidth = 2.2; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - 6.5, -5.5); ctx.lineTo(cx - 4.5, -7);
  ctx.strokeStyle = GLINT; ctx.lineWidth = 1.2; ctx.stroke();
}

/** Heart glasses at the eye-line anchor; two light heart lenses with a frame in the variant colour, bridge, temples to the back via `facing`. */
export const heartglasses: SkinPart = {
  id: 'heartglasses',
  anchor: 'eye-line', swatch: FRAME,
  draw(ctx, f) {
    const frame = f.tint?.fill ?? FRAME, edge = frame;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-1, -4); ctx.lineTo(1, -4); ctx.strokeStyle = edge; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-19, -5); ctx.lineTo(-23, -7); ctx.stroke();
    heart(ctx, -10, frame); heart(ctx, 10, frame);
    ctx.restore();
  },
};
