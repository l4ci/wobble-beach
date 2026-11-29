import type { SkinPart } from '../types';
/** Nose sits below the paired eyes in the existing glasses frame. */
export const carrotnose: SkinPart = {
  id: 'carrotnose', anchor: 'eye-line', swatch: '#f58a22',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.fillStyle = f.tint?.fill ?? '#f58a22'; ctx.strokeStyle = f.tint?.edge ?? '#a9440b'; ctx.lineWidth = 1.1; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(1, 1); ctx.quadraticCurveTo(-2, 4, 1, 7); ctx.quadraticCurveTo(12, 8, 22, 3);
    ctx.quadraticCurveTo(10, 2, 1, 1); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(6, 3); ctx.lineTo(5, 5); ctx.moveTo(11, 4); ctx.lineTo(10, 6); ctx.stroke(); ctx.restore();
  },
};
