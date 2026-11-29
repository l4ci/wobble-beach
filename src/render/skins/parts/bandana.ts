import type { SkinPart } from '../types';

/** Halstuch: Dreieck mit Spitze nach unten, am Nacken verknotet; die Knotenzipfel zeigen auf die abgewandte Seite. */
export const bandana: SkinPart = {
  id: 'bandana',
  anchor: 'neck', swatch: '#2f8cff',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? '#2f8cff', edge = f.tint?.edge ?? '#16508f';
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    ctx.beginPath(); ctx.moveTo(-22, -2); ctx.quadraticCurveTo(0, 4, 22, -2);
    ctx.quadraticCurveTo(12, 6, 0, 14); ctx.quadraticCurveTo(-12, 6, -22, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
    // Knotenzipfel hinten
    ctx.save(); ctx.scale(-f.facing, 1);
    ctx.beginPath(); ctx.moveTo(20, -2); ctx.lineTo(28, -5); ctx.lineTo(27, 1); ctx.lineTo(29, 5); ctx.lineTo(21, 2); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // Punktmuster
    ctx.fillStyle = edge;
    for (const [x, y] of [[-10, 1.5], [0, 3], [10, 1.5], [-4, 8], [4, 8]] as const) { ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
