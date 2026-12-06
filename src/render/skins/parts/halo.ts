import type { SkinPart } from '../types';
import { beginHat } from './hat';

const FILL = '#f4c64e', EDGE = '#8a6015', SHINE = '#fff3b8', GLOW_EDGE = '#e8c45a';

/** Halo: golden ring floating close and flat above the crown (stretched no higher than needed); flat gold with a highlight at the front, no colour variants; symmetric (registered mirrored via `facing`). */
export const halo: SkinPart = {
  id: 'halo',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.4);
    const ring = (): void => {
      ctx.beginPath(); ctx.ellipse(0, -13, 19, 6, 0, 0, Math.PI * 2);
      ctx.moveTo(13, -13); ctx.ellipse(0, -13, 13, 3, 0, 0, Math.PI * 2, true);
    };
    // glow rays
    ctx.strokeStyle = GLOW_EDGE; ctx.lineWidth = 1.2;
    for (const [x0, y0, x1, y1] of [[-23, -18, -26, -21], [23, -18, 26, -21], [0, -21, 0, -25]] as const) {
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
    ctx.lineWidth = 1.4;
    // ring
    ring(); ctx.fillStyle = f.tint?.fill ?? FILL; ctx.fill('evenodd');
    // highlight on the front edge
    ctx.strokeStyle = SHINE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, -13, 16, 4.5, 0, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ring(); ctx.stroke();
    ctx.restore();
  },
};
