import { beginBody } from '../body-transform';
import { swingPath, tailSwing } from '../swing';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { arm } from './limbs';

const FILL = '#f6f4ef', EDGE = '#5c5a60', BLACK = '#26242a';
/** Swing strength of the round tail: a short stump, so it only wags. */
const TAIL = 0.6;

/**
 * Panda costume: white fur suit with the black band over the shoulders (`facing`, +x = front). The black arms end in
 * round paws beside the body, the far one (+x) behind it; two black feet stand on the ground, a round white tail sticks
 * out at the lower back. The neck edge stays below the face.
 */
export const pandabody: SkinPart = {
  id: 'pandabody', anchor: 'body', swatch: FILL, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const tail = swingPath(ctx, tailSwing(f), [-19, 29], [-30, 34], TAIL, f.facing);
    ctx.beginPath(); tail.rigid(-29, 33.5, () => ctx.arc(-29, 33.5, 8, 0, Math.PI * 2)); fillStroke(ctx, f.tint?.fill ?? FILL, f.tint?.edge ?? EDGE);
    arm(ctx, f, 'front', BLACK, f.tint?.edge ?? EDGE);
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
    // Near arm: open at the shoulder, so it grows out of the band
    arm(ctx, f, 'back', BLACK, edge);
    ctx.restore();
  },
};
