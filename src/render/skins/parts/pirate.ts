import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#26262e', EDGE = '#0c0c10';

/** Piratenhut mit hochgeschlagener Krempe; der Totenkopf sitzt vorn (über `PartFrame.facing`). */
export const pirate: SkinPart = {
  id: 'pirate',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    // Krempe: links flach, vorn (+x) weit hochgezogen
    ctx.beginPath(); ctx.moveTo(-34, 10); ctx.quadraticCurveTo(-30, 0, -18, -1); ctx.lineTo(16, -1);
    ctx.quadraticCurveTo(36, -6, 40, 11); ctx.quadraticCurveTo(0, 4, -34, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Kopfteil
    ctx.beginPath(); ctx.moveTo(-19, 0); ctx.bezierCurveTo(-21, -17, -6, -21, 0, -19); ctx.bezierCurveTo(8, -21, 21, -17, 19, 0);
    ctx.quadraticCurveTo(0, 3, -19, 0); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Totenkopf mit gekreuzten Knochen
    ctx.strokeStyle = '#f4f4f4'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-1, -2); ctx.lineTo(11, -7); ctx.moveTo(11, -2); ctx.lineTo(-1, -7); ctx.stroke();
    ctx.fillStyle = '#f4f4f4'; ctx.beginPath(); ctx.arc(5, -10, 3.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = edge; ctx.beginPath(); ctx.arc(3.8, -10.4, 0.9, 0, Math.PI * 2); ctx.arc(6.4, -10.4, 0.9, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
