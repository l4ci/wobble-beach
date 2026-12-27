import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { tailSwing } from './limbs';
import { dot, polygon } from '../../drawing-primitives';

const SKIN = '#35ae9a', EDGE = '#125247', SPOT = '#1f8c7b', SPIKE = '#ffa53d', SPIKE_EDGE = '#9c4f0c';
const BELLY = '#fff0b8', BELLY_EDGE = '#d9b866', TOOTH = '#ffffff', INK = '#1d1a20', CHEEK = '#ff9d8a';
/** Swing strength of the thick, short tail. */
const TAIL = 0.6;

/** Hood with a round snout over the forehead, short blunt teeth, a big friendly eye and a crest of spikes (+x = front). */
export const dinohood: SkinPart = {
  id: 'dinohood', anchor: 'head-top', swatch: SKIN,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // crest, from the brow to the back of the head
    for (const p of [[-4, -9, 0, -25, 9, -9], [-17, -5, -14, -22, -3, -9], [-26, 6, -29, -11, -14, -6], [-25, 17, -37, 5, -24, 3]]) polygon(ctx, p, SPIKE, SPIKE_EDGE, 1.6);
    // teeth below the upper jaw
    ctx.lineWidth = 1;
    for (const [x, y] of [[29, 9.6], [22, 9.6], [15, 9.2], [8, 9.2], [1, 10]]) {
      ctx.beginPath(); ctx.moveTo(x - 3.2, y - 3); ctx.lineTo(x - 2.6, y + 1.6); ctx.quadraticCurveTo(x, y + 6, x + 2.6, y + 1.6); ctx.lineTo(x + 3.2, y - 3); ctx.closePath(); fillStroke(ctx, TOOTH, EDGE);
    }
    // hood with the snout
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-24, 18); ctx.bezierCurveTo(-30, -4, -13, -14, 4, -13); ctx.bezierCurveTo(14, -13, 18, -9, 21, -6);
    ctx.bezierCurveTo(32, -9, 41, -3, 38, 6); ctx.quadraticCurveTo(36, 10, 30, 9); ctx.quadraticCurveTo(10, 5.5, -6, 11); ctx.quadraticCurveTo(-14, 18, -24, 18); ctx.closePath();
    fillStroke(ctx, SKIN, EDGE);
    for (const [x, y, r] of [[-17, 8, 2.8], [-11, 1, 2.1], [-19, 0, 1.7]]) dot(ctx, x, y, r, SPOT);
    dot(ctx, 21, 3, 2.6, CHEEK); dot(ctx, 34, -1, 1.4, EDGE);
    // eye
    dot(ctx, 9, -5, 5.6, TOOTH, EDGE, 1.5); dot(ctx, 10.4, -4.6, 3.3, INK); dot(ctx, 11.6, -6, 1.2, TOOTH);
    ctx.restore();
  },
};

/** Suit with a light ribbed belly; spikes down the back and a short tail stand out behind the body (+x = front). */
export const dinobody: SkinPart = {
  id: 'dinobody', anchor: 'body', swatch: SKIN, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const p of [[-18, -10, -33, -13, -23, 3], [-22, 1, -40, 0, -27, 14], [-25, 12, -41, 14, -28, 25]]) polygon(ctx, p, SPIKE, SPIKE_EDGE, 1.6);
    const tail = swingPath(ctx, tailSwing(f), [-24, 22], [-36, 30], TAIL, f.facing);
    ctx.beginPath(); tail.moveTo(-24, 22); tail.quadraticCurveTo(-33, 30, -41, 24); tail.quadraticCurveTo(-40, 38, -14, 37); ctx.closePath();
    ctx.lineWidth = 1.8; fillStroke(ctx, SKIN, EDGE);
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = SKIN; ctx.fillRect(-42, -2, 84, 46);
    // ribbed belly
    ctx.save(); ctx.beginPath(); ctx.ellipse(10, 23.5, 19, 19.5, 0, 0, Math.PI * 2); ctx.lineWidth = 1.5; fillStroke(ctx, BELLY, BELLY_EDGE); ctx.clip();
    ctx.strokeStyle = BELLY_EDGE; ctx.lineWidth = 1.5;
    for (const y of [12, 20, 28, 36]) { ctx.beginPath(); ctx.moveTo(-10, y); ctx.quadraticCurveTo(10, y + 4, 30, y); ctx.stroke(); }
    ctx.restore();
    for (const [x, y, r] of [[-20, 10, 3.2], [-14, 20, 2.3], [-24, 24, 2.6], [-16, 33, 3]]) dot(ctx, x, y, r, SPOT);
    ctx.beginPath(); ctx.moveTo(-26, -1); ctx.quadraticCurveTo(0, 6, 26, -1); ctx.strokeStyle = EDGE; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  },
};
