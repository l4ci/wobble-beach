import type { SkinPart } from '../types';
import { fillStroke } from './hat';

const FRAME = '#1b1b22', BROW = '#2a2420', NOSE = '#f59aa2', NOSE_EDGE = '#a84a55';

/** Novelty glasses at the eye-line anchor: round clear lenses with a thick frame, bushy brows, big nose with a moustache below, temple to the back. The nose points to the facing side via `PartFrame.facing`. */
export const noseglasses: SkinPart = {
  id: 'noseglasses',
  anchor: 'eye-line', swatch: NOSE,
  draw(ctx, f) {
    const frame = f.tint?.fill ?? FRAME;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // Temple and bridge
    ctx.beginPath(); ctx.moveTo(-15, -2); ctx.lineTo(-22, -4); ctx.moveTo(-2, -2); ctx.lineTo(2, -2);
    ctx.strokeStyle = frame; ctx.lineWidth = 2; ctx.stroke();
    // Lenses
    for (const cx of [-8, 8]) {
      ctx.beginPath(); ctx.arc(cx, -1, 6.4, 0, Math.PI * 2);
      ctx.strokeStyle = frame; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - 4, -4.5); ctx.lineTo(cx - 2, -5.5); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.stroke();
    }
    // Bushy brows on the frame
    for (const cx of [-8, 8]) {
      ctx.beginPath(); ctx.moveTo(cx - 6.5, -7); ctx.quadraticCurveTo(cx, -11.2, cx + 6.5, -7); ctx.quadraticCurveTo(cx, -8.6, cx - 6.5, -7);
      ctx.closePath(); fillStroke(ctx, BROW, BROW);
    }
    // Moustache
    ctx.beginPath(); ctx.moveTo(2, 4.6); ctx.quadraticCurveTo(-5, 3.6, -9, 7.6); ctx.quadraticCurveTo(-3, 6, 2, 8);
    ctx.quadraticCurveTo(8, 6, 13, 7.6); ctx.quadraticCurveTo(9, 3.6, 2, 4.6); ctx.closePath();
    fillStroke(ctx, BROW, BROW);
    // Nose
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-0.5, -2.5); ctx.quadraticCurveTo(2, 0, 6, 0.5); ctx.bezierCurveTo(12, 1, 12, 6.8, 6.5, 6.6);
    ctx.quadraticCurveTo(1.5, 6.8, -0.5, 4.6); ctx.quadraticCurveTo(-2.2, 1, -0.5, -2.5); ctx.closePath();
    fillStroke(ctx, NOSE, NOSE_EDGE);
    ctx.beginPath(); ctx.arc(7.5, 2.6, 1.1, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.restore();
  },
};
