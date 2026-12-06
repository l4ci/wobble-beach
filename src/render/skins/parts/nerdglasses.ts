import type { SkinPart } from '../types';

const FRAME = '#1b1b22', LENS = '#e8f4ff', GLINT = '#ffffff', TAPE = '#f1e3c4';

function lens(ctx: CanvasRenderingContext2D, cx: number, frame: string): void {
  ctx.beginPath(); ctx.roundRect(cx - 7.5, -9, 15, 13, 3);
  ctx.fillStyle = LENS; ctx.fill();
  ctx.strokeStyle = frame; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - 5, -6.5); ctx.lineTo(cx - 2, -6.5);
  ctx.strokeStyle = GLINT; ctx.lineWidth = 1.2; ctx.stroke();
}

/** Nerd glasses at the eye-line anchor; large square light lenses, thick frame in the variant colour, tape on the bridge, one temple to the back. */
export const nerdglasses: SkinPart = {
  id: 'nerdglasses',
  anchor: 'eye-line', swatch: FRAME,
  draw(ctx, f) {
    const frame = f.tint?.fill ?? FRAME, edge = f.tint?.edge ?? f.palette.line;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    lens(ctx, -9, frame); lens(ctx, 9, frame);
    ctx.beginPath(); ctx.moveTo(-2, -4); ctx.lineTo(2, -4); ctx.strokeStyle = frame; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-17, -4); ctx.lineTo(-22, -6); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(-3.5, -6.5, 7, 5, 1); ctx.fillStyle = TAPE; ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 0.8; ctx.stroke();
    ctx.restore();
  },
};
