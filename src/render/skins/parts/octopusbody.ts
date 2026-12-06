import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#e8628a', EDGE = '#7a1f3d', SUCKER = '#f8c6d4';

/** Hem of tentacle tips: notches at y 27, round tips between them down to y 44. */
const HEM = [-42, -28, -14, 0, 14, 28, 42];

/**
 * Octopus costume: pink suit whose hem ends in round tentacle tips, with two rows of suckers on the facing side
 * (`facing`, +x = front). The neck edge stays below the face.
 */
export const octopusbody: SkinPart = {
  id: 'octopusbody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Suit with a wavy tentacle hem
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 27);
    for (let i = HEM.length - 1; i > 0; i--) {
      const a = HEM[i]!, b = HEM[i - 1]!, m = (a + b) / 2;
      ctx.bezierCurveTo(a - 1, 38, m + 6, 44, m, 44);
      ctx.bezierCurveTo(m - 6, 44, b + 1, 38, b, 27);
    }
    ctx.closePath();
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke();
    // Tentacle seams
    ctx.lineWidth = 1.2;
    for (const x of HEM.slice(1, -1)) { ctx.beginPath(); ctx.moveTo(x, 27); ctx.lineTo(x, 21); ctx.stroke(); }
    // Suckers: two rows at the front, one on each tip
    ctx.fillStyle = SUCKER; ctx.lineWidth = 1;
    const dots: (readonly [number, number, number])[] = [
      [16, 8, 2.6], [16, 16, 2.8], [26, 11, 2.3], [26, 19, 2.4], [6, 12, 2.2],
      [-35, 34, 2], [-21, 34, 2], [-7, 34, 2], [7, 34, 2], [21, 34, 2], [35, 34, 2], [-21, 40, 1.6], [-7, 40, 1.6], [7, 40, 1.6], [21, 40, 1.6],
    ];
    for (const [x, y, r] of dots) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    // Neck edge
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
