import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';

const RED = '#e0303d', EDGE = '#7a1520';

function begin(ctx: CanvasRenderingContext2D, f: PartFrame): void {
  ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale); ctx.lineJoin = 'round'; ctx.lineWidth = 1.5;
}

/** Red cloth mask of the classic hero, tied at the back of the head with a knot and two short loose ends. The band ends at the edge of the head; the eyes and their expression stay visible (+x = front). */
export const eyemask: SkinPart = {
  id: 'eyemask', anchor: 'eye-line', swatch: RED, clipToBody: true,
  drawBehind(ctx, f) {
    // strap from the band to the knot: it shows only where a stretched head is narrower
    begin(ctx, f); ctx.beginPath(); ctx.moveTo(-6, -6); ctx.lineTo(-32, -3.4); ctx.lineTo(-32, 1.4); ctx.lineTo(-6, 5); ctx.closePath(); fillStroke(ctx, RED, EDGE); ctx.restore();
  },
  draw(ctx, f) {
    begin(ctx, f);
    ctx.beginPath(); ctx.moveTo(-41, -4.5); ctx.quadraticCurveTo(-14, -13, 0, -7); ctx.quadraticCurveTo(12, -12.5, 40, -8);
    ctx.lineTo(40, 3); ctx.quadraticCurveTo(24, 8, 14, 8.8); ctx.quadraticCurveTo(5, 9, 0, 4.2); ctx.quadraticCurveTo(-6, 9, -14, 8.8); ctx.quadraticCurveTo(-25, 8, -41, 2.5); ctx.closePath();
    // one wide hole for a single eye
    const holes = f.frontEye?.x === 0 ? [[0, 11]] : [[-8, 6.6], [8, 6.6]];
    for (const [x, rx] of holes) { ctx.moveTo(x + rx, 0); ctx.ellipse(x, 0, rx, 5.7, 0, 0, Math.PI * 2, true); }
    ctx.fillStyle = RED; ctx.fill('evenodd'); ctx.strokeStyle = EDGE; ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    begin(ctx, f);
    for (const y of [-9, 7]) { ctx.beginPath(); ctx.moveTo(-32, -1); ctx.lineTo(-41, y - 2.5); ctx.lineTo(-39.5, y + 3); ctx.closePath(); fillStroke(ctx, RED, EDGE); }
    ctx.beginPath(); ctx.ellipse(-32, -1, 3.4, 3.8, 0, 0, Math.PI * 2); fillStroke(ctx, RED, EDGE);
    ctx.restore();
  },
};
