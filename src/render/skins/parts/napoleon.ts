import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2a2d3a', EDGE = '#0e0f16', TRIM = '#ffc83d';

/** Zweispitz quer über dem Kopf; die Kokarde sitzt vorn (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`). */
export const napoleon: SkinPart = {
  id: 'napoleon',
  anchor: 'head-top',
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    ctx.translate(0, 3.5);
    ctx.beginPath(); ctx.moveTo(-36, 10); ctx.bezierCurveTo(-30, -6, -14, -19, 0, -17); ctx.bezierCurveTo(14, -19, 30, -6, 36, 10);
    ctx.quadraticCurveTo(28, 7, 20, 5); ctx.quadraticCurveTo(9, -6, -20, 5); ctx.quadraticCurveTo(-28, 7, -36, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Goldborte entlang der Unterkante
    ctx.strokeStyle = TRIM; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-33, 7); ctx.quadraticCurveTo(-26, 5, -20, 3); ctx.quadraticCurveTo(9, -8, 20, 3); ctx.quadraticCurveTo(26, 5, 33, 7); ctx.stroke();
    // Kokarde
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(21, -3, 4.2, 0, Math.PI * 2); fillStroke(ctx, '#f4f4f4', edge);
    ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.arc(21, -3, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
