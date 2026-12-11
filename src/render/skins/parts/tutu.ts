import { wrapBand } from '../wrap-band';
import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

/** Swing strength of the skirt: short and stiff tulle, so low. */
const STRENGTH = 0.5;

/** The skirt deliberately extends beyond the belly; only the bow changes facing. */
export const tutu: SkinPart = {
  id: 'tutu', anchor: 'body', swatch: '#f4a3ca', swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.fillStyle = f.tint?.fill ?? '#f4a3ca'; ctx.strokeStyle = f.tint?.edge ?? '#99466f';
    ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
    const edges = f.bodyEdgesAt?.(10) ?? { left: -23, right: 23 };
    // Only the skirt bends with the movement, from the waistband down (#2302); band and bow stay.
    const p = swingPath(ctx, f, [0, 10], [0, 25], STRENGTH, 1);
    ctx.beginPath(); p.moveTo(edges.left, 10); p.quadraticCurveTo(-31, 16, -40, 25);
    for (let x = -40; x < 40; x += 16) p.quadraticCurveTo(x + 8, 37, x + 16, 25);
    p.quadraticCurveTo(31, 16, edges.right, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 0.8;
    for (const x of [-27, -13, 0, 13, 27]) {
      ctx.beginPath(); p.moveTo(x * 0.65, 13); p.quadraticCurveTo(x * 0.9, 21, x, 29); ctx.stroke();
    }
    ctx.lineWidth = 1.2;
    wrapBand(ctx, f, 6, 14, 25);
    ctx.translate(f.facing * 14, 10); ctx.scale(f.facing, 1);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-5, -3); ctx.lineTo(-5, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(5, -3); ctx.lineTo(5, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff8ee'; ctx.beginPath(); ctx.arc(0, 0, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
