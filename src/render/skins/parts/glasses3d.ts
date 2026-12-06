import type { SkinPart } from '../types';

const RED = '#e03a3a', CYAN = '#38d4e8', CARD = '#f1e3c4', INK = '#2b2b33';

function lens(ctx: CanvasRenderingContext2D, cx: number, color: string): void {
  ctx.beginPath(); ctx.roundRect(cx - 7.5, -8, 15, 11, 2);
  ctx.fillStyle = color; ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - 5, -5.5); ctx.lineTo(cx - 2.5, -5.5);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.1; ctx.stroke();
}

/** 3D glasses on the eye-line anchor; cardboard frame, left lens red, right lens cyan, fixed colours without variants. */
export const glasses3d: SkinPart = {
  id: 'glasses3d',
  anchor: 'eye-line', swatch: RED,
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.roundRect(-18, -9.5, 36, 14, 3); ctx.fillStyle = CARD; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-18, -5); ctx.lineTo(-23, -6); ctx.stroke();
    lens(ctx, -9, RED); lens(ctx, 9, CYAN);
    ctx.restore();
  },
};
