import { tintFill } from '../../gold';
import type { SkinPart } from '../types';

const FILL = '#2f8cff', EDGE = '#143f85';

/** Kappe am Kopfscheitel; der Schirm zeigt über `PartFrame.facing` zum Netz (+x auf Seite 0, −x auf Seite 1). */
export const cap: SkinPart = {
  id: 'cap',
  anchor: 'head-top',
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    const fill = tintFill(ctx, f.tint, FILL, [-21, -11, 44, 12]);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 2.2;
    // Schirm
    ctx.beginPath(); ctx.moveTo(10, 5); ctx.quadraticCurveTo(30, 0, 44, 11); ctx.quadraticCurveTo(26, 12, 10, 9); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Krone
    ctx.beginPath(); ctx.moveTo(-21, 9); ctx.bezierCurveTo(-21, -9, -2, -11, 9, -11); ctx.bezierCurveTo(22, -11, 27, -2, 27, 7);
    ctx.quadraticCurveTo(3, 3, -21, 9); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Knopf
    ctx.fillStyle = edge; ctx.beginPath(); ctx.arc(9, -11, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
