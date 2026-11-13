import { tintFill } from '../../gold';
import type { SkinPart } from '../types';

const FILL = '#ff3b6b', EDGE = '#a81e45';

/** Stirnband am Kopfscheitel, folgt der Kopfwölbung; Knoten hinten über `PartFrame.facing` (−x auf Seite 0, +x auf Seite 1). */
export const headband: SkinPart = {
  id: 'headband',
  anchor: 'head-top',
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    const fill = tintFill(ctx, f.tint, FILL, [-34, 3, 22, 17]);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 2;
    // Knoten
    ctx.beginPath(); ctx.moveTo(-22, 12); ctx.lineTo(-34, 7); ctx.lineTo(-32, 17); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Band
    ctx.beginPath(); ctx.moveTo(-22, 9); ctx.quadraticCurveTo(0, 3, 22, 9);
    ctx.lineTo(22, 15); ctx.quadraticCurveTo(0, 9, -22, 15); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
