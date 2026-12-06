import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#3b2470', EDGE = '#170c33', BAND = '#f0c23a', BAND_EDGE = '#8a6410';
const SPARKLES: readonly (readonly [number, number, number, string])[] = [
  [-10, -20, 2.6, '#ffe27a'], [5, -23, 2, '#f4f4ff'], [-3, -12, 2.2, '#ff8fd0'], [9, -14, 2.4, '#ffe27a'],
  [-12, -7, 1.8, '#f4f4ff'], [3, -4, 1.6, '#ffe27a'],
];

/** Four-pointed glitter star around (x, y). */
function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  const w = r * 0.32;
  ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + w, y - w); ctx.lineTo(x + r, y); ctx.lineTo(x + w, y + w);
  ctx.lineTo(x, y + r); ctx.lineTo(x - w, y + w); ctx.lineTo(x - r, y); ctx.lineTo(x - w, y - w); ctx.closePath();
  ctx.fillStyle = color; ctx.fill();
}

/**
 * New Year's Eve top hat: night-violet hat full of glitter stars, golden band with a star at the front
 * (+x on side 0, −x on side 1 via `PartFrame.facing`). The brim lies on the head; the eyes stay clear.
 */
export const glittertophat: SkinPart = {
  id: 'glittertophat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    // crown, flaring slightly toward the top
    ctx.beginPath(); ctx.moveTo(-16, 7); ctx.lineTo(-18, -27); ctx.quadraticCurveTo(-1, -32, 16, -27); ctx.lineTo(14, 6);
    ctx.quadraticCurveTo(-1, 9, -16, 7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    for (const [x, y, r, c] of SPARKLES) sparkle(ctx, x, y, r, c);
    // top with glitter edge
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(-1, -27.5, 17, 3, 0, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
    sparkle(ctx, -8, -27.5, 1.8, '#f4f4ff'); sparkle(ctx, 6, -28, 1.8, '#ffe27a');
    // golden band with a star at the front
    ctx.beginPath(); ctx.moveTo(-16.5, 0); ctx.quadraticCurveTo(-1, 3, 14.5, -1); ctx.lineTo(14, 6); ctx.quadraticCurveTo(-1, 9, -16, 7); ctx.closePath();
    fillStroke(ctx, BAND, BAND_EDGE);
    ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 === 0 ? 5.2 : 2.2;
      ctx.lineTo(8 + Math.cos(a) * r, 3 + Math.sin(a) * r);
    }
    ctx.closePath(); fillStroke(ctx, '#fff1a8', BAND_EDGE);
    // brim: lower and wider at the back, curving up slightly just above the eyes at the front
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-28, 8); ctx.quadraticCurveTo(-25, 15, -13, 14); ctx.quadraticCurveTo(3, 13, 14, 10); ctx.quadraticCurveTo(23, 8, 26, 4);
    ctx.quadraticCurveTo(21, 7, 14, 6); ctx.quadraticCurveTo(-1, 10, -16, 7); ctx.quadraticCurveTo(-23, 8, -28, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    sparkle(ctx, -20, 9.5, 1.6, '#ffe27a'); sparkle(ctx, 18, 7.5, 1.4, '#f4f4ff');
    ctx.restore();
  },
};
