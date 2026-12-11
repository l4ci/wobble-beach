import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';

/** Swing strength of the cloth tip and the knot ends: a small, stiff cloth, so below medium. */
const STRENGTH = 0.7;

/** Neckerchief: triangle pointing down from the body outline on both sides (#2320), knotted at the nape; the knot ends point to the far side. */
export const bandana: SkinPart = {
  id: 'bandana',
  anchor: 'neck', swatch: '#2f8cff', swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? '#2f8cff', edge = f.tint?.edge ?? '#16508f';
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    const e = edgesAt(f, -2, 24.9);
    // The top edge stays on the neck; the cloth tip below it swings.
    const cloth = swingPath(ctx, f, [0, 4], [0, 9], STRENGTH, 1);
    ctx.beginPath(); cloth.moveTo(e.left, -2); cloth.quadraticCurveTo(0, 4, e.right, -2);
    cloth.quadraticCurveTo(12, 6, 0, 14); cloth.quadraticCurveTo(-12, 6, e.left, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
    // knot ends at the back; they start inside the cloth corner and stay within the neck slot frame (x ±30)
    ctx.save(); ctx.scale(-f.facing, 1);
    // The ends bend out of the knot.
    const knot = swingPath(ctx, f, [22, 0], [27, 1], STRENGTH, -f.facing as 1 | -1);
    ctx.beginPath(); knot.moveTo(20, -2); knot.lineTo(28, -5); knot.lineTo(27, 1); knot.lineTo(29, 5); knot.lineTo(21, 2); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // dot pattern, riding on the cloth
    ctx.fillStyle = edge;
    for (const [x, y] of [[-10, 1.5], [0, 3], [10, 1.5], [-4, 8], [4, 8]] as const) { ctx.beginPath(); cloth.rigid(x, y, () => ctx.arc(x, y, 1, 0, Math.PI * 2)); ctx.fill(); }
    ctx.restore();
  },
};
