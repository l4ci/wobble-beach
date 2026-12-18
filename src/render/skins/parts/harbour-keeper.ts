import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat } from './hat';
import { dot, line, paint, polygon } from '../../drawing-primitives';

const INK = '#14244d', RED = '#f84b48', GOLD = '#faba17', CREAM = '#fffbe7';

export const lighthouse: SkinPart = {
  id: 'lighthouse', anchor: 'head-top', swatch: RED,
  draw(ctx, f) {
    beginHat(ctx, f, true);
    polygon(ctx, [-17, 3, -11, -23, 11, -23, 17, 3], CREAM, INK, 2);
    polygon(ctx, [-15, -4, 13, -12, 11, -19, -13, -12], RED);
    ctx.beginPath(); ctx.roundRect(-10, -32, 20, 10, 1); paint(ctx, '#ffca38', INK, 2);
    for (const s of [-1, 1]) {
      line(ctx, s * 4, -30, s * 4, -23, INK, 1.5);
      line(ctx, s * 15, -28, s * 21, -30, '#ffae14', 2.8);
    }
    polygon(ctx, [-14, -32, 0, -40, 14, -32], RED, INK, 2);
    ctx.fillStyle = INK; ctx.fillRect(-15, -23, 30, 4);
    ctx.beginPath(); ctx.roundRect(-3, -5, 6, 10, 3); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-28, 9); ctx.quadraticCurveTo(-24, -1, -17, -1);
    ctx.quadraticCurveTo(-13, 6, -5, 2); ctx.quadraticCurveTo(1, -3, 8, 3);
    ctx.quadraticCurveTo(13, 7, 19, 1); ctx.quadraticCurveTo(26, 2, 28, 9);
    ctx.quadraticCurveTo(2, 6, -28, 9); paint(ctx, '#5ee9df', '#144465', 2);
    ctx.restore();
  },
};

export const raincoat: SkinPart = {
  id: 'raincoat', anchor: 'body', swatch: GOLD, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round';
    ctx.fillStyle = GOLD; ctx.fillRect(-41, -4, 82, 48);
    ctx.fillStyle = CREAM; ctx.fillRect(-40, 26, 80, 6);
    ctx.fillStyle = INK; ctx.fillRect(-40, 34, 80, 9);
    polygon(ctx, [-36, 18, -29, -6, -10, -6, 0, 5, 10, -6, 29, -6, 36, 18, 10, 9, 0, 6, -10, 9], '#ffc82e', '#804012');
    line(ctx, 0, 6, 0, 34, INK, 2.7);
    for (const y of [12, 20, 28]) dot(ctx, 5, y, 1.6, INK);
    ctx.beginPath(); ctx.roundRect(-24, 14, 13, 9, 1); paint(ctx, '#ffca38', INK, 1.4);
    line(ctx, -24, 16, -11, 16, INK);
    ctx.restore();
  },
};
