import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#d6342c', EDGE = '#6e1712', SHIELD = '#f4c64e', SHIELD_EDGE = '#8a6015';

/**
 * Fire helmet in three-quarter view: dome with ribs and comb, long neck brim at the back and a brass shield at the front
 * (+x on side 0, −x on side 1 via `PartFrame.facing`); comb and ribs run toward the facing side. The dome sits on
 * the head, the brim at the front stays above the eyes.
 */
export const firehelmet: SkinPart = {
  id: 'firehelmet',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    // brim: short at the front, long at the back and sloping over the nape
    ctx.beginPath(); ctx.moveTo(-39, 16); ctx.quadraticCurveTo(-33, 8, -21, 6.5); ctx.lineTo(20, 5);
    ctx.quadraticCurveTo(28, 6, 30, 10); ctx.quadraticCurveTo(2, 9, -39, 16); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // dome
    ctx.beginPath(); ctx.moveTo(-23, 10); ctx.bezierCurveTo(-25, -12, -9, -18, 2, -18); ctx.bezierCurveTo(13, -18, 24, -11, 22, 7);
    ctx.quadraticCurveTo(0, 9, -23, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // ribs and comb, offset toward the facing side
    ctx.lineWidth = 1.4; ctx.beginPath();
    ctx.moveTo(-15, 9); ctx.quadraticCurveTo(-13, -6, -3, -16); ctx.moveTo(8, 7); ctx.quadraticCurveTo(10, -6, 7, -16);
    ctx.stroke();
    ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-14, -11); ctx.quadraticCurveTo(0, -22, 15, -13); ctx.stroke();
    // brass shield at the front
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(12, 6); ctx.lineTo(11.5, -6); ctx.quadraticCurveTo(16.5, -12, 21.5, -6); ctx.lineTo(21, 5.5); ctx.quadraticCurveTo(16.5, 7.5, 12, 6); ctx.closePath();
    fillStroke(ctx, SHIELD, SHIELD_EDGE);
    ctx.beginPath(); ctx.arc(16.5, 0, 2.6, 0, Math.PI * 2); fillStroke(ctx, fill, SHIELD_EDGE);
    ctx.restore();
  },
};
