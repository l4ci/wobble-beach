import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';
import { swingPath } from '../swing';

// Coordinates at the mouth anchor: the tongue hangs out of the mouth, x ±5, y 1…12. Symmetric, no `facing`. Absent in the smash expression (teeth bared).
/** Swing strength of the tongue: short and soft, it flops from the mouth edge; low so it stays below the mouth. */
const STRENGTH = 0.6;

export const TONGUE_BASE = { fill: '#ff5a7a', edge: '#a8213f' } as const;

export const tongue: SkinPart = {
  id: 'tongue',
  anchor: 'mouth', swatch: TONGUE_BASE.fill, swing: STRENGTH, mouth: 'noTongue',
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    if (f.expression === 'smash') return;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? TONGUE_BASE.fill, edge = f.tint?.edge ?? TONGUE_BASE.edge;
    // The tongue flops below the mouth edge with the movement (#2302)
    const p = swingPath(ctx, f, [0, 1], [0, 7], STRENGTH, 1);
    ctx.beginPath(); p.moveTo(-5, 1); p.lineTo(-5, 7.5); p.quadraticCurveTo(-5, 12.5, 0, 12.5);
    p.quadraticCurveTo(5, 12.5, 5, 7.5); p.lineTo(5, 1); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); p.moveTo(0, 4); p.lineTo(0, 9); ctx.lineWidth = 0.9; ctx.strokeStyle = edge; ctx.stroke();
    ctx.restore();
  },
};
