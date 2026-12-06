import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f0d48a', EDGE = '#9a7630', WEAVE = '#d9b766', RIBBON = '#5fb0e6', RIBBON_EDGE = '#2c6e9c';
const PETAL_RED = '#f2557a', PETAL_WHITE = '#fffaf0', PETAL_EDGE = '#9c3550', HEART = '#ffd23b', LEAF = '#5cb85c', LEAF_EDGE = '#2f7a34';

/**
 * Midsummer straw hat: low round crown with weave lines, light blue band, wide soft brim that rests on the head
 * at the sides. A bunch of flowers on the band at the front (+x on side 0, −x on side 1 via `PartFrame.facing`).
 * The brim stays above the eyes.
 */
export const strawsunhat: SkinPart = {
  id: 'strawsunhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    // Crown
    ctx.beginPath(); ctx.moveTo(-17, 6); ctx.bezierCurveTo(-18, -20, 17, -22, 17, 5); ctx.quadraticCurveTo(0, 8, -17, 6); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Weave lines
    ctx.strokeStyle = WEAVE; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const y of [-10, -5]) { ctx.moveTo(-15, y + 2); ctx.quadraticCurveTo(0, y - 3, 15, y + 2); }
    ctx.stroke();
    // Band
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-17.4, 0); ctx.quadraticCurveTo(0, -4, 17.2, 0); ctx.lineTo(17, 5.5); ctx.quadraticCurveTo(0, 8.5, -17, 6); ctx.closePath();
    fillStroke(ctx, RIBBON, RIBBON_EDGE);
    // Brim: wide, drooping slightly outside, lower edge follows the head
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-34, 11); ctx.quadraticCurveTo(-30, 4, -17, 5); ctx.quadraticCurveTo(0, 8, 17, 4.5);
    ctx.quadraticCurveTo(31, 2, 35, 6.5); ctx.quadraticCurveTo(28, 10.5, 16, 9.5); ctx.quadraticCurveTo(0, 13, -16, 12.5);
    ctx.quadraticCurveTo(-28, 16, -34, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.strokeStyle = WEAVE; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(-30, 10); ctx.quadraticCurveTo(-24, 7, -16, 8.6); ctx.quadraticCurveTo(0, 10.4, 16, 7.4); ctx.quadraticCurveTo(25, 5.6, 31, 6.6); ctx.stroke();
    // Leaves and flowers on the band at the front
    ctx.lineWidth = 0.9;
    for (const [x, y, a] of [[6, -1, -2.4], [17, -2, -0.5]] as const) {
      ctx.beginPath(); ctx.ellipse(x, y, 4.2, 1.8, a, 0, Math.PI * 2); fillStroke(ctx, LEAF, LEAF_EDGE);
    }
    for (const [x, y, r, petal] of [[9, -4, 3.6, PETAL_RED], [14.5, 0.5, 3, PETAL_WHITE], [5.5, 2, 2.6, PETAL_RED]] as const) {
      ctx.lineWidth = 0.8;
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.55, 0, Math.PI * 2); fillStroke(ctx, petal, PETAL_EDGE);
      }
      ctx.fillStyle = HEART; ctx.beginPath(); ctx.arc(x, y, r * 0.38, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },
};
