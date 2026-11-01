import type { SkinPart } from '../types';

const LENS = '#1b1b22', GLINT = '#9a9aa6';

function lens(ctx: CanvasRenderingContext2D, cx: number, ink: string): void {
  ctx.beginPath(); ctx.roundRect(cx - 7, -7, 14, 10, 4);
  ctx.fillStyle = LENS; ctx.fill();
  ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke();
}

/** Sonnenbrille am Augenlinien-Anker; zwei dunkle Gläser, Steg, Bügel, grauer Glanzstrich. */
export const sunglasses: SkinPart = {
  id: 'sunglasses',
  anchor: 'eye-line',
  draw(ctx, f) {
    const ink = f.palette.line;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    lens(ctx, -8, ink); lens(ctx, 8, ink);
    ctx.beginPath(); ctx.moveTo(-1, -4); ctx.lineTo(1, -4); ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(15, -4); ctx.lineTo(21, -6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-12, -5); ctx.lineTo(-9, -5); ctx.strokeStyle = GLINT; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
  },
};
