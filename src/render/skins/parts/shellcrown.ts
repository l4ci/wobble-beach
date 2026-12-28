import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const CORAL = '#ff8a73', CORAL_EDGE = '#9c3a2c', CREAM = '#fff0d2', CREAM_EDGE = '#a5814c', GOLD = '#ffcf4a', GOLD_EDGE = '#8a6200', PEARL = '#ffffff', PEARL_EDGE = '#8fa3b8';

/** Scallop shell that stands on (x, y). */
function shell(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number, fill: string, edge: string): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(turn); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-r * 0.3, 0); ctx.lineTo(-r, -r * 0.9);
  for (let i = 0; i < 5; i++) { const a = Math.PI * (1.12 + i * 0.19), b = Math.PI * (1.12 + (i + 0.5) * 0.19); ctx.quadraticCurveTo(Math.cos(a) * r * 1.08, -r * 0.75 + Math.sin(a) * r * 1.12, Math.cos(b) * r * 1.05, -r * 0.75 + Math.sin(b) * r * 1.05); }
  ctx.lineTo(r, -r * 0.9); ctx.lineTo(r * 0.3, 0); ctx.closePath(); fillStroke(ctx, fill, edge);
  ctx.lineWidth = 1.1; ctx.beginPath(); for (const u of [-0.55, 0, 0.55]) { ctx.moveTo(u * r * 0.3, -1.5); ctx.lineTo(u * r, -r * 1.45); } ctx.stroke();
  ctx.restore();
}

/** Golden band with a large coral shell in the middle, two light shells beside it and pearls between them (+x = front). */
export const shellcrown: SkinPart = {
  id: 'shellcrown', anchor: 'head-top', swatch: CORAL,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.6);
    for (const [x, y, r, turn] of [[-21, 2, 7, -0.5], [23, 1, 7, 0.5]]) shell(ctx, x, y, r, turn, CORAL, CORAL_EDGE);
    for (const [x, y, r, turn] of [[-11, -1, 9, -0.22], [14, -2, 9, 0.22]]) shell(ctx, x, y, r, turn, CREAM, CREAM_EDGE);
    shell(ctx, 2, -1, 12.5, 0, CORAL, CORAL_EDGE);
    ctx.beginPath(); ctx.moveTo(-25, 2); ctx.quadraticCurveTo(0, -5, 26, 1); ctx.lineTo(26, 7); ctx.quadraticCurveTo(0, 1, -25, 8); ctx.closePath(); fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.lineWidth = 1.1; for (const [x, y] of [[-18, 3.4], [-8, 1.6], [2, 1], [12, 1.4], [21, 2.8]]) { ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); fillStroke(ctx, PEARL, PEARL_EDGE); }
    ctx.restore();
  },
};
