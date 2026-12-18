import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat } from './hat';
import { dot, line, paint } from '../../drawing-primitives';

const INK = '#14244d', AQUA = '#37eed9', PINK = '#ff4d71', VIOLET = '#7145dc';
const BARS = [7, 13, 5, 10, 16, 6, 11];
const LIGHTS = [AQUA, PINK, '#ffca38'];

function earCup(ctx: CanvasRenderingContext2D, x: number): void {
  ctx.beginPath(); ctx.roundRect(x - 6, -1, 12, 18, 5); paint(ctx, INK, '#333071', 1.8);
  ctx.beginPath(); ctx.ellipse(x, 8, 4.4, 5.6, 0, 0, Math.PI * 2); paint(ctx, '#814efa', AQUA, 1.5);
  dot(ctx, x, 8, 1.9, '#fffbe7');
}

export const headphones: SkinPart = {
  id: 'headphones', anchor: 'head-top', swatch: INK,
  // The cup on the side the player faces must slip behind the cheek.
  drawBehind(ctx, f) {
    beginHat(ctx, f, true); earCup(ctx, 26); ctx.restore();
  },
  draw(ctx, f) {
    beginHat(ctx, f, true);
    ctx.beginPath(); ctx.moveTo(-24, 10); ctx.bezierCurveTo(-22, -15, 19, -15, 24, 6);
    ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.stroke();
    ctx.strokeStyle = AQUA; ctx.lineWidth = 2.5; ctx.stroke();
    earCup(ctx, -24); ctx.restore();
  },
};

export const equaliser: SkinPart = {
  id: 'equaliser', anchor: 'body', swatch: VIOLET, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = '#27204b'; ctx.fillRect(-42, -3, 84, 48);
    for (const s of [-1, 1]) {
      ctx.save(); ctx.scale(s, 1);
      ctx.beginPath(); ctx.moveTo(16, -4); ctx.lineTo(42, -5); ctx.lineTo(42, 43); ctx.lineTo(19, 43);
      ctx.quadraticCurveTo(28, 21, 16, -4); paint(ctx, VIOLET, INK, 1.8);
      ctx.beginPath(); ctx.moveTo(20, -2); ctx.quadraticCurveTo(32, 13, 27, 31);
      ctx.strokeStyle = PINK; ctx.lineWidth = 2.8; ctx.stroke(); ctx.restore();
    }
    line(ctx, -39, 33, 39, 33, AQUA, 2); line(ctx, -39, 37, 39, 37, PINK, 2);
    for (let i = 0; i < BARS.length; i++) {
      const x = (i - 3) * 4, h = BARS[i] / 2;
      line(ctx, x, 16 - h, x, 16 + h, LIGHTS[(i + 1) % LIGHTS.length], 2.65);
    }
    ctx.restore();
  },
};
