import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';

const FILL = '#2f3340', EDGE = '#111318', METAL = '#dce3ec', METAL_EDGE = '#5a6878';
/** A stiff rubber tube: under medium, so the disc does not lift far toward the neck. */
const STRENGTH = 0.7;

/** Stethoscope around the neck (#2806): one tube (variant colour) loops from body side to body side, metal ear tubes at its upper ends,
 * and a stem from the lowest point of the loop carries the chest piece on the facing side (via `facing`). */
export const stethoscope: SkinPart = {
  id: 'stethoscope',
  anchor: 'neck', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.scale(f.facing, 1);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const e = facingEdges(edgesAt(f, -4, 24.2), f.facing), back = e.left + 1, front = e.right - 1;
    // The tube hinges at the neck (y −4) and bends down to y 12; the disc (centre y 18) rides below that end.
    const tube = swingPath(ctx, f, [2, -4], [2, 12], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath();
    tube.moveTo(back, -4); tube.quadraticCurveTo(-15, 8, 1, 9); tube.quadraticCurveTo(17, 8, front, -4);
    const loop = (color: string, width: number): void => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
    loop(f.tint?.edge ?? EDGE, 4.2); loop(f.tint?.fill ?? FILL, 2.6);
    // Stem to the chest piece
    ctx.beginPath(); tube.moveTo(1, 9); tube.bezierCurveTo(0, 17, 4, 21, 11, 18);
    loop(f.tint?.edge ?? EDGE, 4.2); loop(f.tint?.fill ?? FILL, 2.6);
    // Metal ear tubes at both ends
    ctx.beginPath(); tube.moveTo(back, -4); tube.lineTo(back + 3.4, 1.2); tube.moveTo(front, -4); tube.lineTo(front - 3.4, 1.2);
    loop(METAL_EDGE, 3.8); loop(METAL, 2);
    // Metal joint of the loop and the stem
    tube.rigid(1, 9, () => { ctx.beginPath(); ctx.arc(1, 9, 2.3, 0, Math.PI * 2); ctx.fillStyle = METAL; ctx.fill(); loop(METAL_EDGE, 1.1); });
    // Chest piece
    tube.rigid(11, 18, () => {
      ctx.beginPath(); ctx.arc(12, 18, 5.4, 0, Math.PI * 2); ctx.fillStyle = METAL; ctx.fill(); loop(METAL_EDGE, 1.5);
      ctx.beginPath(); ctx.arc(12, 18, 2.9, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); loop(METAL_EDGE, 0.9);
    });
    ctx.restore();
  },
};
