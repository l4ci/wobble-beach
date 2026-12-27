import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { beginBody } from './limbs';

const FILL = '#f6f4ef', EDGE = '#5c5a60', BLACK = '#26242a';

/**
 * Panda costume: white fur suit with the black band over the shoulders (`facing`, +x = front). Both black arms hang
 * from the band and end in round paws beside the body; two black feet stand on the ground, a round white tail sticks
 * out at the lower back. The neck edge stays below the face.
 */
export const pandabody: SkinPart = {
  id: 'pandabody', anchor: 'body', swatch: FILL, clipToBody: true,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    ctx.beginPath(); ctx.arc(-29, 33.5, 8, 0, Math.PI * 2); fillStroke(ctx, f.tint?.fill ?? FILL, f.tint?.edge ?? EDGE);
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Shoulder band: below the neck across the upper body, slightly curved at the bottom
    ctx.fillStyle = BLACK;
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 9);
    ctx.quadraticCurveTo(0, 17, -42, 9); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = edge;
    ctx.beginPath(); ctx.moveTo(42, 9); ctx.quadraticCurveTo(0, 17, -42, 9); ctx.stroke();
    // Neck edge
    ctx.strokeStyle = fill; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    for (const x of [-13, 14]) { ctx.beginPath(); ctx.ellipse(x, 38.2, 9.5, 4.8, 0, 0, Math.PI * 2); fillStroke(ctx, BLACK, edge); }
    // Arms: open at the shoulder, so they grow out of the band
    ctx.beginPath(); ctx.moveTo(-21, 3); ctx.bezierCurveTo(-30, 2, -37, 9, -40, 19);
    ctx.bezierCurveTo(-42.5, 29, -31, 32, -28.5, 24); ctx.bezierCurveTo(-27, 19, -25, 16, -20, 12.5); fillStroke(ctx, BLACK, edge);
    ctx.beginPath(); ctx.moveTo(22, 3); ctx.bezierCurveTo(31, 2, 37, 9, 40, 19);
    ctx.bezierCurveTo(42.5, 29, 31.5, 32, 29, 24); ctx.bezierCurveTo(27.5, 19, 26, 16, 21, 12.5); fillStroke(ctx, BLACK, edge);
    ctx.restore();
  },
};
