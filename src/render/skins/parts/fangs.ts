import type { PartFrame, SkinPart } from '../types';
import { mouthTopY } from '../face';
import { fillStroke } from './hat';

// Coordinates at the mouth anchor. Two canines hang exactly at the upper mouth edge of the expression (`mouthTopY`), at x ±2.5…±5.
// Symmetric, no `facing`. The expression comes from `f.expression`. The variant colour tints the teeth.
export const fangs: SkinPart = {
  id: 'fangs',
  anchor: 'mouth', swatch: '#ffffff', mouth: 'noTeeth',
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    const kind = f.expression ?? 'neutral';
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1;
    const fill = f.tint?.fill ?? '#ffffff', edge = f.tint?.edge ?? '#8d8d99';
    const len = kind === 'cheer' ? 3.2 : 4;
    for (const s of [1, -1]) {
      const a = s * 2.5, b = s * 5, tip = s * 3.75;
      ctx.beginPath(); ctx.moveTo(a, mouthTopY(kind, a, true)); ctx.lineTo(b, mouthTopY(kind, b, true)); ctx.lineTo(tip, mouthTopY(kind, tip, true) + len); ctx.closePath();
      fillStroke(ctx, fill, edge);
    }
    ctx.restore();
  },
};
