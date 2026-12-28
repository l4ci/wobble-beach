import type { SkinPart } from '../types';
import { fillStroke } from './hat';

const RED = '#e0303d', EDGE = '#7a1520';

/** Red cloth mask of the classic hero, tied at the back of the head with two short loose ends. The eyes and their expression stay visible (+x = front). */
export const eyemask: SkinPart = {
  id: 'eyemask', anchor: 'eye-line', swatch: RED,
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.5;
    // loose ends behind the knot
    ctx.beginPath(); ctx.moveTo(-33, -4); ctx.lineTo(-41, -11); ctx.lineTo(-39.5, -2); ctx.lineTo(-42, 7); ctx.lineTo(-32, 3); ctx.closePath(); fillStroke(ctx, RED, EDGE);
    ctx.beginPath(); ctx.moveTo(-34, -5.5); ctx.quadraticCurveTo(-14, -12.5, 0, -7); ctx.quadraticCurveTo(12, -12.5, 24.5, -9);
    ctx.quadraticCurveTo(25.5, 6, 14, 8.8); ctx.quadraticCurveTo(5, 9, 0, 4.2); ctx.quadraticCurveTo(-6, 9, -14, 8.8); ctx.quadraticCurveTo(-25, 8, -34, 3); ctx.closePath();
    // one wide hole for a single eye
    const holes = f.frontEye?.x === 0 ? [[0, 11]] : [[-8, 6.6], [8, 6.6]];
    for (const [x, rx] of holes) { ctx.moveTo(x + rx, 0); ctx.ellipse(x, 0, rx, 5.7, 0, 0, Math.PI * 2, true); }
    ctx.fillStyle = RED; ctx.fill('evenodd'); ctx.strokeStyle = EDGE; ctx.stroke();
    ctx.restore();
  },
};
