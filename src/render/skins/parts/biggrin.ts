import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';
import { LIPSTICK_BASE } from './lipstick';

// Coordinates at the mouth anchor: 12 px below the eye line. Wide grin in x ±15, y 0…11. The opaque lips
// with the row of teeth cover every standard mouth drawn (neutral, jump, smash, lost, cheer lie in y 0…8).
// The variant colour applies to lips and outline, the teeth stay white. Symmetric, needs no `facing`.
const TEETH = '#ffffff';

export const biggrin: SkinPart = {
  id: 'biggrin',
  anchor: 'mouth', swatch: LIPSTICK_BASE.fill,
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? LIPSTICK_BASE.fill, edge = f.tint?.edge ?? LIPSTICK_BASE.edge;
    // Lip ring.
    ctx.beginPath(); ctx.moveTo(-15, 0); ctx.quadraticCurveTo(0, 2, 15, 0); ctx.quadraticCurveTo(0, 21, -15, 0); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Row of teeth inside: white, with gaps and a jaw line.
    const teeth = () => { ctx.beginPath(); ctx.moveTo(-12.5, 1.6); ctx.quadraticCurveTo(0, 3.4, 12.5, 1.6); ctx.quadraticCurveTo(0, 15, -12.5, 1.6); ctx.closePath(); };
    teeth(); ctx.fillStyle = TEETH; ctx.fill();
    ctx.save(); teeth(); ctx.clip();
    ctx.strokeStyle = edge; ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (const x of [-8, -4, 0, 4, 8]) { ctx.moveTo(x, 0); ctx.lineTo(x, 12); }
    ctx.moveTo(-13, 5.4); ctx.lineTo(13, 5.4);
    ctx.stroke();
    ctx.restore();
    teeth(); ctx.lineWidth = 0.9; ctx.strokeStyle = edge; ctx.stroke();
    ctx.restore();
  },
};
