import type { SkinPart } from '../types';
import { frontEyeCenter } from '../face';
import { fillStroke } from './hat';

const FILL = '#1f1d22', EDGE = '#09080a', STRAP = '#141216';

/** Pirate eye patch at the eye-line anchor: patch over the front eye, strap diagonally across the forehead to the back. Oriented via `PartFrame.facing`. */
export const eyepatch: SkinPart = {
  id: 'eyepatch',
  anchor: 'eye-line', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    const c = f.frontEye ?? frontEyeCenter();
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // strap: from the patch diagonally across the forehead to the back, briefly out to the temple
    ctx.beginPath(); ctx.moveTo(c.x - 4, c.y - 4); ctx.quadraticCurveTo(-6, -8, -22, -8.5);
    ctx.moveTo(c.x + 5, c.y - 2); ctx.lineTo(c.x + 12, c.y - 4);
    ctx.strokeStyle = STRAP; ctx.lineWidth = 1.6; ctx.stroke();
    // patch
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(c.x - 6.5, c.y - 3.5); ctx.quadraticCurveTo(c.x, c.y - 6.5, c.x + 6.5, c.y - 3.5);
    ctx.quadraticCurveTo(c.x + 7.5, c.y + 3.5, c.x, c.y + 6.5); ctx.quadraticCurveTo(c.x - 7.5, c.y + 3.5, c.x - 6.5, c.y - 3.5);
    ctx.closePath(); fillStroke(ctx, fill, edge);
    // seam
    ctx.beginPath(); ctx.moveTo(c.x - 4, c.y - 2); ctx.quadraticCurveTo(c.x, c.y - 4, c.x + 4, c.y - 2);
    ctx.strokeStyle = '#4a4650'; ctx.lineWidth = 0.7; ctx.stroke();
    ctx.restore();
  },
};
