import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';

// Koordinaten am Mund-Anker: zwei Eckzähne bei x ±5, y 0…8. Symmetrisch, kein `facing`. Variantenfarbe tönt die Zähne.
export const fangs: SkinPart = {
  id: 'fangs',
  anchor: 'mouth',
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1;
    const fill = f.tint?.fill ?? '#ffffff', edge = f.tint?.edge ?? '#8d8d99';
    for (const s of [1, -1]) {
      ctx.beginPath(); ctx.moveTo(s * 3, 0.5); ctx.lineTo(s * 7.5, 0.5); ctx.lineTo(s * 5.3, 8); ctx.closePath();
      fillStroke(ctx, fill, edge);
    }
    ctx.restore();
  },
};
