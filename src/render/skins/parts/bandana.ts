import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';

/** Neckerchief: triangle pointing down from the body outline on both sides (#2320), knotted at the nape; the knot ends point to the far side. */
export const bandana: SkinPart = {
  id: 'bandana',
  anchor: 'neck', swatch: '#2f8cff',
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? '#2f8cff', edge = f.tint?.edge ?? '#16508f';
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    const e = edgesAt(f, -2, 24.9);
    ctx.beginPath(); ctx.moveTo(e.left, -2); ctx.quadraticCurveTo(0, 4, e.right, -2);
    ctx.quadraticCurveTo(12, 6, 0, 14); ctx.quadraticCurveTo(-12, 6, e.left, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
    // knot ends at the back; they start inside the cloth corner and stay within the neck slot frame (x ±30)
    ctx.save(); ctx.scale(-f.facing, 1);
    ctx.beginPath(); ctx.moveTo(20, -2); ctx.lineTo(28, -5); ctx.lineTo(27, 1); ctx.lineTo(29, 5); ctx.lineTo(21, 2); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // dot pattern
    ctx.fillStyle = edge;
    for (const [x, y] of [[-10, 1.5], [0, 3], [10, 1.5], [-4, 8], [4, 8]] as const) { ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
