import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';

const FILL = '#f7f4ec', EDGE = '#8e8a80', SHADE = '#d9d4c8';

/**
 * Long white aviator scarf: wide wrap around the neck from the body outline on both sides (#2320), knot at the front, one fringed end hangs down at the front,
 * the long end flutters horizontally to the back (via `PartFrame.facing`, +x = front).
 */
export const whitescarf: SkinPart = {
  id: 'whitescarf',
  anchor: 'neck', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 1.3;
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    // Long end flutters horizontally to the back
    ctx.beginPath(); ctx.moveTo(-14, -1); ctx.bezierCurveTo(-19, -5, -23, 0, -27, -4); ctx.lineTo(-28, 4);
    ctx.bezierCurveTo(-23, 7, -19, 3, -14, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of [0.15, 0.45, 0.75]) { ctx.moveTo(-27.4 - t * 0.6, -4 + t * 8); ctx.lineTo(-30, -3.5 + t * 8); }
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
    ctx.beginPath(); ctx.moveTo(9, 5); ctx.lineTo(17, 4); ctx.quadraticCurveTo(18.5, 8.5, 19, 11.6);
    ctx.lineTo(10.5, 12.2); ctx.quadraticCurveTo(10, 8.5, 9, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = SHADE; ctx.beginPath(); ctx.moveTo(14, 6); ctx.quadraticCurveTo(14.8, 8.5, 14.8, 11.4); ctx.stroke();
    ctx.strokeStyle = edge; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of [0.12, 0.38, 0.62, 0.88]) { const x = 10.5 + t * 8.5, y = 12.2 - t * 0.6; ctx.moveTo(x, y); ctx.lineTo(x, y + 1.4); }
    ctx.stroke();
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.ellipse(13, 3.5, 5, 3.8, -0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
