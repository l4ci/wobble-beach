import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#f6f4ef', EDGE = '#5c5a60', BLACK = '#26242a';

/**
 * Panda costume: white fur suit with the black band over the shoulders and black arm patches on the flank and
 * belly edge, aligned to the facing side (`facing`, +x = front); belly and lower body stay white. The neck edge stays below
 * the face.
 */
export const pandabody: SkinPart = {
  id: 'pandabody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    ctx.fillStyle = BLACK;
    // Shoulder band: below the neck across the upper body, slightly curved at the bottom
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 9);
    ctx.quadraticCurveTo(0, 17, -42, 9); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(42, 9); ctx.quadraticCurveTo(0, 17, -42, 9); ctx.stroke();
    // Arms: rear patch on the flank, front patch at the belly edge, both hang from the band
    for (const [x, y, rx, ry, rot] of [[-19, 19, 10, 14, 0.3], [31, 17, 8, 13, -0.3]] as const) {
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fill();
    }
    // Neck edge
    ctx.strokeStyle = fill; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
