import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#f7f4ec', EDGE = '#9a9182', FOLD = '#ddd6c6', CLASP = '#e2b33c', CLASP_EDGE = '#7d5a10';

/** Weiße Toga: über die vordere Schulter gelegt, hintere Schulter frei, schräge Faltenbahnen und goldene Fibel (über `PartFrame.facing`, +x = vorne). */
export const toga: SkinPart = {
  id: 'toga', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Tuch, hintere Schulter frei
    ctx.fillStyle = FILL; ctx.strokeStyle = EDGE; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-42, 18); ctx.quadraticCurveTo(-24, 4, -4, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 44); ctx.lineTo(-42, 44); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-42, 18); ctx.quadraticCurveTo(-24, 4, -4, -2); ctx.stroke();
    // Faltenbahnen von der Schulter zur Hüfte
    ctx.strokeStyle = FOLD; ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (const d of [4, 10, 16, 22]) { ctx.moveTo(8 + d * 0.8, -2 + d * 0.3); ctx.quadraticCurveTo(-4 + d * 0.6, 10 + d, -40, 18 + d); }
    ctx.stroke();
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const d of [7, 19]) { ctx.moveTo(8 + d * 0.8, -2 + d * 0.3); ctx.quadraticCurveTo(-4 + d * 0.6, 10 + d, -40, 18 + d); }
    ctx.stroke();
    // Fibel auf der vorderen Schulter
    ctx.fillStyle = CLASP; ctx.strokeStyle = CLASP_EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(9, 3, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
