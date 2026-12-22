import type { PartFrame, SkinPart } from '../types';
import { mouthTopY } from '../face';
import { fillStroke } from './hat';

const INK = '#33201c';

// Coordinates at the mouth anchor. Two canines hang exactly at the upper mouth edge of the expression (`mouthTopY`), at x ±2.2…±5.8,
// long and curved inward so they show below the lip at match size (#2806). Symmetric, no `facing`. The expression comes from
// `f.expression`. The variant colour tints the teeth; the dark outline sets them off from every body colour.
export const fangs: SkinPart = {
  id: 'fangs',
  anchor: 'mouth', swatch: '#ffffff', mouth: 'noTeeth',
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    const kind = f.expression ?? 'neutral';
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1;
    const fill = f.tint?.fill ?? '#ffffff';
    const len = kind === 'cheer' ? 7 : 8;
    for (const s of [1, -1]) {
      const a = s * 2.2, b = s * 5.8, tip = s * 3.7, ya = mouthTopY(kind, a, true), yb = mouthTopY(kind, s * 5, true), y = Math.min(ya, yb) + len;
      ctx.beginPath(); ctx.moveTo(a, ya); ctx.lineTo(b, yb); ctx.quadraticCurveTo(s * 6, y - 2.6, tip, y); ctx.quadraticCurveTo(s * 2.3, y - 3, a, ya); ctx.closePath();
      fillStroke(ctx, fill, INK);
    }
    ctx.restore();
  },
};
