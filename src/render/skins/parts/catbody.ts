import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { arm, pawFeet, tailSwing, tentacle } from './limbs';

const FILL = '#2a2630', EDGE = '#0d0b12', CHEST = '#8a8494', CHEST_EDGE = '#55505e', FUR = '#4a4454', LIMB_EDGE = '#5f586c';
/** Swing strength of the tail: long and soft, but low enough to stay in sight below the arm. */
const TAIL = 0.7;

/**
 * Cat costume: black fur suit with a light grey chest bib below the neck toward the facing side, shaggy at the bottom
 * (`facing`, +x = front); fine lighter fur strokes keep the dark suit readable. The tail curls low behind the back arm, the arms
 * and feet end in light grey paws. The neckline stays below the face.
 */
export const catbody: SkinPart = {
  id: 'catbody', anchor: 'body', swatch: FILL, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    tentacle(ctx, [[-12, 34], [-20, 40], [-28, 40.2], [-34, 39.6], [-38, 39.2], [-39.5, 37.5], [-39.3, 34.6]], 3.4, 2.6, f.tint?.fill ?? FILL, LIMB_EDGE,
      swingPath(ctx, tailSwing(f), [-16, 37], [-30, 40], TAIL, f.facing));
    arm(ctx, f, 'front', f.tint?.fill ?? FILL, LIMB_EDGE, CHEST, true);
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // fur strokes on back and flank
    ctx.strokeStyle = FUR; ctx.lineWidth = 1.3;
    for (const [x, y] of [[-28, 12], [-20, 22], [-31, 30], [-14, 34]] as const) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x - 3, y + 3, x - 2, y + 6); ctx.stroke();
    }
    // light chest bib below the neck, ending in soft fur tufts at the bottom
    ctx.beginPath(); ctx.moveTo(2, 2); ctx.quadraticCurveTo(15, 6, 28, 1);
    ctx.quadraticCurveTo(30, 12, 25, 19);
    ctx.quadraticCurveTo(22, 25, 19, 20); ctx.quadraticCurveTo(15, 28, 11, 20); ctx.quadraticCurveTo(7, 24, 5, 17);
    ctx.quadraticCurveTo(1, 10, 2, 2); ctx.closePath();
    ctx.fillStyle = CHEST; ctx.strokeStyle = CHEST_EDGE; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    // neckline
    ctx.strokeStyle = edge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    const fill = f.tint?.fill ?? FILL;
    beginBody(ctx, f);
    pawFeet(ctx, CHEST, CHEST_EDGE);
    arm(ctx, f, 'back', fill, LIMB_EDGE, CHEST, true);
    ctx.restore();
  },
};
