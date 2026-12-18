import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { dot, paint, polygon } from '../../drawing-primitives';

const INK = '#14244d', AQUA = '#37eed9', PINK = '#ff4d71', GOLD = '#ffca38';
const BOWS = [[-27.3, 4, -0.5], [-28.3, 23, 0.4], [-34.3, 35, -0.3]];

export const kitefestival: SkinPart = {
  id: 'kitefestival', anchor: 'body', swatch: PINK, clipToBody: true,
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-15, -9); ctx.bezierCurveTo(-40, -5, -18, 13, -33, 27);
    ctx.quadraticCurveTo(-42, 34, -35, 40); ctx.strokeStyle = INK; ctx.lineWidth = 2.3; ctx.stroke();
    for (const [x, y, angle] of BOWS) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
      polygon(ctx, [-5, -3, 0, -1, 5, -3, 5, 3, 0, 1, -5, 3], GOLD, INK, 1.3);
      ctx.restore();
    }
    polygon(ctx, [-40, -2, -30, -15, -15, -3, -28, 14], AQUA, INK, 2);
    polygon(ctx, [-30, -15, -29, -3, -40, -2], PINK, INK, 1);
    polygon(ctx, [-29, -3, -15, -3, -28, 14], PINK, INK, 1);
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-27, -9); ctx.quadraticCurveTo(0, 6, 27, -9);
    ctx.lineTo(29, -2); ctx.quadraticCurveTo(0, 12, -29, -2); ctx.closePath(); paint(ctx, PINK, INK);
    dot(ctx, -3, 1, 4, GOLD, INK, 1.5);
    ctx.beginPath(); ctx.moveTo(-3, 5); ctx.quadraticCurveTo(-4, 14, 5, 17);
    ctx.quadraticCurveTo(18, 19, 14, 30); ctx.quadraticCurveTo(11, 36, 7, 39);
    ctx.strokeStyle = INK; ctx.lineWidth = 2.1; ctx.stroke();
    polygon(ctx, [-15, 13, -3, 4, 9, 13, -3, 29], AQUA, INK, 1.9);
    polygon(ctx, [-15, 13, -3, 13, -3, 4], PINK, INK, 1.2);
    polygon(ctx, [-3, 13, 9, 13, -3, 29], PINK, INK, 1.2);
    polygon(ctx, [10, 24, 15, 26, 20, 23, 20, 30, 15, 28, 10, 30], GOLD, INK, 1.3);
    polygon(ctx, [7, 30, 10, 34, 15, 35, 11, 39, 9, 35, 4, 34], PINK, INK, 1.1);
    ctx.restore();
  },
};
