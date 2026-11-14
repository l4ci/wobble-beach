import type { SkinPart } from '../types';
/** Costume snow-white fur, deliberately independent of dyed hair/moustaches.
 * A wide opening preserves the expression mouth and the moustache above it. */
export const santabeard: SkinPart = {
  id: 'santabeard', anchor: 'mouth',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    const opening = f.expression === 'cheer' || f.expression === 'jump' || f.expression === 'smash' ? 9 : 7;
    ctx.fillStyle = f.tint?.fill ?? '#fff8ee'; ctx.strokeStyle = f.tint?.edge ?? '#a7b4be'; ctx.lineWidth = 1.1; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-16, -4); ctx.quadraticCurveTo(-18, 7, -10, 10);
    ctx.lineTo(-7, 10); ctx.quadraticCurveTo(-3, 14, 0, 14); ctx.quadraticCurveTo(4, 14, 8, 10);
    ctx.quadraticCurveTo(18, 7, 16, -4); ctx.lineTo(9, -3);
    ctx.lineTo(9, opening); ctx.quadraticCurveTo(0, opening + 1, -9, opening); ctx.lineTo(-9, -3); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-9, 8); ctx.lineTo(-7, 10); ctx.moveTo(9, 8); ctx.lineTo(7, 10); ctx.stroke(); ctx.restore();
  },
};
