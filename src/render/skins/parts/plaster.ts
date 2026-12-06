import type { SkinPart } from '../types';
import { fillStroke } from './hat';

const FILL = '#e6b98a', EDGE = '#9c6b3e', PAD = '#f7e7cf';

/** Plaster at the eye-line anchor: diagonal on the rear cheek below the eye (at the front the eye is at the head edge), gauze pad in the middle, air holes at the ends. Directed via `PartFrame.facing`; leaves the eyes clear. */
export const plaster: SkinPart = {
  id: 'plaster',
  anchor: 'eye-line', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.translate(-15.5, 5.2); ctx.rotate(0.4);
    ctx.lineWidth = 0.9; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.roundRect(-5, -2.1, 10, 4.2, 2); fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.rect(-1.6, -1.4, 3.2, 2.8); ctx.fillStyle = PAD; ctx.fill();
    ctx.fillStyle = edge;
    for (const x of [-3.7, -2.7, 2.7, 3.7]) for (const y of [-0.7, 0.7]) { ctx.beginPath(); ctx.arc(x, y, 0.35, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
