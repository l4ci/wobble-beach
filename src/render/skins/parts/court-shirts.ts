import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { dot, line, polygon } from '../../drawing-primitives';

const NAVY = '#122854', WHITE = '#fffbe7', INK = '#14244d', GOLD = '#ffca38';

export const sashjersey: SkinPart = {
  id: 'sashjersey', anchor: 'body', swatch: NAVY, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = NAVY; ctx.fillRect(-41, -3, 82, 46);
    polygon(ctx, [-41, -3, -18, -3, 37, 29, 37, 44, 27, 44, -41, 6], '#ff425d');
    polygon(ctx, [-41, 9, 25, 44, 10, 44, -41, 17], '#37eed9');
    ctx.beginPath(); ctx.moveTo(-12, -3); ctx.lineTo(12, -3); ctx.quadraticCurveTo(0, 14, -12, -3);
    ctx.fillStyle = WHITE; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-8, -3); ctx.lineTo(8, -3); ctx.quadraticCurveTo(0, 8, -8, -3);
    ctx.fillStyle = NAVY; ctx.fill();
    for (const s of [-1, 1]) line(ctx, s * 24, -2, s * 30, 20, WHITE, 2.3);
    dot(ctx, 13, 9, 5.3, WHITE);
    for (const s of [-1, 1]) line(ctx, 13, 7, 13 + s * 3, 10, '#c62d45', 1.8);
    line(ctx, -26, 35, 29, 35, INK, 4);
    ctx.restore();
  },
};

export const refereeshirt: SkinPart = {
  id: 'refereeshirt', anchor: 'body', swatch: WHITE, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = WHITE; ctx.fillRect(-41, -3, 82, 47);
    ctx.fillStyle = INK;
    for (let x = -32; x <= 32; x += 13) ctx.fillRect(x - 3, -3, 6, 40);
    ctx.fillRect(-39, 29, 78, 15); line(ctx, -38, 28, 38, 28, GOLD, 3.2);
    polygon(ctx, [-13, -3, 13, -3, 0, 8], INK);
    polygon(ctx, [7, 6, 21, 6, 21, 15, 14, 20, 7, 15], GOLD, INK);
    line(ctx, 10, 10, 18, 10, INK, 1.4); line(ctx, 10, 13, 16, 13, INK, 1.4);
    ctx.restore();
  },
};
