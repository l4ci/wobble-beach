import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';

const FILL = '#f7f4ec', EDGE = '#8e8a80', SHADE = '#d9d4c8';
/** Swing strength of the short fringed end at the front (light cloth, medium); the long end at the back lifts and drops at half of it. */
const STRENGTH = 1;

/**
 * Long white aviator scarf: wide wrap around the neck from the body outline on both sides (#2320), knot at the front, one fringed end hangs down at the front,
 * the long end flutters horizontally to the back (via `PartFrame.facing`, +x = front).
 */
export const whitescarf: SkinPart = {
  id: 'whitescarf',
  anchor: 'neck', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 1.3;
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    // Long end flutters horizontally to the back
    const tail = swingPath(ctx, f, [-17, 3], [-23, 3], STRENGTH / 2, f.facing as 1 | -1);
    ctx.beginPath(); tail.moveTo(-14, -1); tail.bezierCurveTo(-19, -5, -23, 0, -27, -4); tail.lineTo(-28, 4);
    tail.bezierCurveTo(-23, 7, -19, 3, -14, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of [0.15, 0.45, 0.75]) {
      const x = -27.4 - t * 0.6, y = -4 + t * 8;
      tail.rigid(x, y, () => { ctx.moveTo(x, y); ctx.lineTo(-30, -3.5 + t * 8); });
    }
    ctx.stroke();
    // Wide wrap around the neck, fold line in the middle
    ctx.lineWidth = 1.3;
    const top = facingEdges(edgesAt(f, -3, 24.6), f.facing), bottom = facingEdges(edgesAt(f, 6, 27.2), f.facing);
    ctx.beginPath(); ctx.moveTo(top.left, -3); ctx.quadraticCurveTo(0, 5, top.right, -3); ctx.lineTo(bottom.right, 6);
    ctx.quadraticCurveTo(0, 15, bottom.left, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = SHADE; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-22, 2); ctx.quadraticCurveTo(0, 10, 22, 2); ctx.stroke();
    // Fringed end hanging at the front, knot above it
    ctx.strokeStyle = edge; ctx.lineWidth = 1.3;
    const end = swingPath(ctx, f, [14, 5.5], [14.5, 9], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); end.moveTo(9, 5); end.lineTo(17, 4); end.quadraticCurveTo(18.5, 8.5, 19, 11.6);
    end.lineTo(10.5, 12.2); end.quadraticCurveTo(10, 8.5, 9, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = SHADE; ctx.beginPath(); end.moveTo(14, 6); end.quadraticCurveTo(14.8, 8.5, 14.8, 11.4); ctx.stroke();
    ctx.strokeStyle = edge; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of [0.12, 0.38, 0.62, 0.88]) { const x = 10.5 + t * 8.5, y = 12.2 - t * 0.6; end.rigid(x, y, () => { ctx.moveTo(x, y); ctx.lineTo(x, y + 1.4); }); }
    ctx.stroke();
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.ellipse(13, 3.5, 5, 3.8, -0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
