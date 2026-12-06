import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#2a2630', EDGE = '#0d0b12', CHEST = '#8a8494', CHEST_EDGE = '#55505e', FUR = '#4a4454';

/**
 * Cat costume: black fur suit with a light grey chest bib below the neck toward the facing side, shaggy at the bottom
 * (`facing`, +x = front); fine lighter fur strokes keep the dark suit readable. The neckline stays below the
 * face.
 */
export const catbody: SkinPart = {
  id: 'catbody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // fur strokes on back and flank
    ctx.strokeStyle = FUR; ctx.lineWidth = 1.3;
    for (const [x, y] of [[-28, 12], [-20, 22], [-31, 30], [-14, 34]] as const) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x - 3, y + 3, x - 2, y + 6); ctx.stroke();
    }
    // light chest bib below the neck, ending in soft fur tufts at the bottom
    ctx.beginPath(); ctx.moveTo(2, 2); ctx.quadraticCurveTo(15, 6, 28, 1);
    ctx.quadraticCurveTo(30, 12, 25, 19);
    ctx.quadraticCurveTo(22, 25, 19, 20); ctx.quadraticCurveTo(15, 28, 11, 20); ctx.quadraticCurveTo(7, 24, 5, 17);
    ctx.quadraticCurveTo(1, 10, 2, 2); ctx.closePath();
    ctx.fillStyle = CHEST; ctx.strokeStyle = CHEST_EDGE; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    // neckline
    ctx.strokeStyle = edge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
