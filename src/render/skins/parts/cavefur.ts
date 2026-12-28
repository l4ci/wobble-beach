import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';

const FUR = '#cdb58e', EDGE = '#5b4326', SPOT = '#7a5a38', TUFT = '#efe0c2';

/** Fur over one shoulder with brown spots and a ragged hem (+x = front). */
export const cavefur: SkinPart = {
  id: 'cavefur', anchor: 'body', swatch: FUR, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-41, -8); ctx.lineTo(-13, -8); ctx.lineTo(-7, 0); ctx.lineTo(-3, 0); ctx.lineTo(3, 7); ctx.lineTo(9, 7); ctx.lineTo(16, 13); ctx.lineTo(24, 12); ctx.lineTo(41, 17); ctx.lineTo(41, 34);
    for (const [x, y] of [[30, 32], [25, 39], [18, 33], [11, 41], [4, 34], [-3, 41], [-10, 34], [-17, 40], [-23, 32], [-30, 37], [-41, 32]]) ctx.lineTo(x, y);
    ctx.closePath(); fillStroke(ctx, FUR, EDGE);
    ctx.fillStyle = SPOT;
    for (const [x, y, rx, turn] of [[-20, 3, 4.4, 0.4], [-9, 11, 3.4, -0.5], [-24, 17, 4, -0.3], [-12, 24, 4.6, 0.3], [3, 18, 4, 0.7], [12, 27, 4.4, -0.4], [24, 21, 4.2, 0.4], [1, 30, 2.8, 0], [-25, 28, 2.6, 0.2]]) { ctx.beginPath(); ctx.ellipse(x, y, rx, rx * 0.68, turn, 0, Math.PI * 2); ctx.fill(); }
    // light fur along the upper edge
    ctx.strokeStyle = TUFT; ctx.lineWidth = 2; ctx.beginPath(); for (const [x, y] of [[-12, -3], [-5, 4], [2, 10], [11, 13.5], [21, 16]]) { ctx.moveTo(x, y); ctx.lineTo(x - 3, y + 3); } ctx.stroke();
    ctx.restore();
  },
};
