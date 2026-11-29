import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#3ddc84', EDGE = '#1b7f47';

/** Fahrradhelm: Kuppel mit Lüftungsschlitzen; der Schirm zeigt nach vorn (über `PartFrame.facing`). */
export const bikehelmet: SkinPart = {
  id: 'bikehelmet',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    // Schirm
    ctx.beginPath(); ctx.moveTo(18, 3); ctx.quadraticCurveTo(34, 2, 40, 10); ctx.quadraticCurveTo(28, 9, 18, 9); ctx.closePath();
    fillStroke(ctx, edge, edge);
    // Kuppel
    ctx.beginPath(); ctx.moveTo(-25, 10); ctx.bezierCurveTo(-28, -13, -9, -21, 3, -20); ctx.bezierCurveTo(19, -19, 27, -6, 25, 10);
    ctx.quadraticCurveTo(0, 5, -25, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Lüftungsschlitze
    ctx.strokeStyle = edge; ctx.lineWidth = 2.4; ctx.beginPath();
    for (const x of [-13, -3, 7, 16]) { ctx.moveTo(x - 1, -2); ctx.quadraticCurveTo(x - 2, -9, x + 2, -16); }
    ctx.stroke();
    ctx.restore();
  },
};
