import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';

// Coordinates at the mouth anchor: the tongue hangs out of the mouth, x ±5, y 1…12. Symmetric, no `facing`. Absent in the smash expression (teeth bared).
export const TONGUE_BASE = { fill: '#ff5a7a', edge: '#a8213f' } as const;

export const tongue: SkinPart = {
  id: 'tongue',
  anchor: 'mouth', swatch: TONGUE_BASE.fill,
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    if (f.expression === 'smash') return;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? TONGUE_BASE.fill, edge = f.tint?.edge ?? TONGUE_BASE.edge;
    ctx.beginPath(); ctx.moveTo(-5, 1); ctx.lineTo(-5, 7.5); ctx.quadraticCurveTo(-5, 12.5, 0, 12.5);
    ctx.quadraticCurveTo(5, 12.5, 5, 7.5); ctx.lineTo(5, 1); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, 9); ctx.lineWidth = 0.9; ctx.strokeStyle = edge; ctx.stroke();
    ctx.restore();
  },
};
