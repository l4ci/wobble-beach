import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';
import { fillStroke } from './hat';

const FILL = '#2c2c33', EDGE = '#0e0e12', METAL = '#d6dbe2', METAL_EDGE = '#6b7380';

/** Camera on a strap: V strap from the body outline on both sides (#2320), body in the variant colour with a silver top plate, large lens, shutter button and flash window. Oriented via `facing` (shutter at the front), offset 3 units toward the facing side, y −3…14. */
export const camera: SkinPart = {
  id: 'camera',
  anchor: 'neck', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // strap to the top plate corners (camera x ±7); the round cap ends inside the 2.6 px body outline
    const e = edgesAt(f, -3, 24.6), cx = f.facing * 3;
    ctx.beginPath(); ctx.moveTo(e.left + 0.4, -3); ctx.lineTo(cx - 7, 5); ctx.moveTo(e.right - 0.4, -3); ctx.lineTo(cx + 7, 5);
    ctx.strokeStyle = EDGE; ctx.lineWidth = 2.8; ctx.stroke();
    ctx.strokeStyle = '#5a4636'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.translate(cx, 0); ctx.scale(f.facing, 1);
    ctx.lineWidth = 1.1;
    // top plate with shutter button
    ctx.beginPath(); ctx.rect(4, 2.4, 3, 1.6); fillStroke(ctx, METAL, METAL_EDGE);
    ctx.beginPath(); ctx.roundRect(-9, 3.6, 18, 3.4, 1.2); fillStroke(ctx, METAL, METAL_EDGE);
    // body
    ctx.beginPath(); ctx.roundRect(-9, 6, 18, 7.6, 1.6); fillStroke(ctx, fill, edge);
    // lens
    ctx.beginPath(); ctx.arc(0.5, 9.4, 4.4, 0, Math.PI * 2); fillStroke(ctx, METAL, METAL_EDGE);
    ctx.beginPath(); ctx.arc(0.5, 9.4, 2.8, 0, Math.PI * 2); fillStroke(ctx, '#1d2a3a', '#0b0f15');
    ctx.beginPath(); ctx.arc(-0.4, 8.4, 0.9, 0, Math.PI * 2); ctx.fillStyle = '#9fc4ea'; ctx.fill();
    // flash window
    ctx.beginPath(); ctx.rect(-7.6, 7.2, 3, 2); ctx.fillStyle = '#f4f1e6'; ctx.fill();
    ctx.restore();
  },
};
