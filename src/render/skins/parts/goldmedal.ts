import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';

/** Gold medal on a red ribbon: the V ribbon runs from the body outline on both sides (#2320), the disc sits 5 units offset toward the facing side (y 4…14). Gold only, no variants. */
/** A light medal, but the V ribbon is short: a bit under medium, so its upper side does not lift flat. */
const STRENGTH = 0.8;

export const goldmedal: SkinPart = {
  id: 'goldmedal',
  anchor: 'neck', swatch: '#f4c64e', swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const cx = f.facing * 5;
    // The round cap ends inside the 2.6 px body outline.
    const e = edgesAt(f, -3, 24.6);
    // the ribbon hinges at the neck (y −3) and bends to the knot (y 5); the disc rides on the knot
    const ribbon = swingPath(ctx, f, [cx, -3], [cx, 5], STRENGTH, 1);
    ctx.beginPath(); ribbon.moveTo(e.left + 0.5, -3); ribbon.lineTo(cx, 5); ribbon.lineTo(e.right - 0.5, -3);
    ctx.strokeStyle = '#8f1f2e'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.strokeStyle = '#d6293f'; ctx.lineWidth = 2; ctx.stroke();
    ribbon.rigid(cx, 5, () => {
      ctx.beginPath(); ctx.arc(cx, 9, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#f4c64e'; ctx.strokeStyle = '#8a6015'; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, 9, 3, 0, Math.PI * 2); ctx.lineWidth = 0.8; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - 0.9, 7.6); ctx.lineTo(cx + 0.5, 6.8); ctx.lineTo(cx + 0.5, 11.2); ctx.lineWidth = 1; ctx.stroke();
    });
    ctx.restore();
  },
};
