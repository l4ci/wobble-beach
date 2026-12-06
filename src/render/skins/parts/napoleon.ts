import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2a2d3a', EDGE = '#0e0f16', TRIM = '#ffc83d';

/** Bicorne across the head; the cockade sits at the front (+x on side 0, −x on side 1 via `PartFrame.facing`). */
export const napoleon: SkinPart = {
  id: 'napoleon',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    ctx.translate(0, 4);
    ctx.beginPath(); ctx.moveTo(-36, 10); ctx.bezierCurveTo(-30, -6, -14, -19, 0, -17); ctx.bezierCurveTo(14, -19, 30, -6, 36, 10);
    ctx.quadraticCurveTo(0, -2, -36, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Gold trim along the lower edge
    ctx.strokeStyle = TRIM; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-33, 7); ctx.quadraticCurveTo(0, -4, 33, 7); ctx.stroke();
    // Cockade
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(21, -3, 4.2, 0, Math.PI * 2); fillStroke(ctx, '#f4f4f4', edge);
    ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.arc(21, -3, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
