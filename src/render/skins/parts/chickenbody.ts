import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';

/** Swing strength of the wattle: a short flap of skin, so low. */
const STRENGTH = 0.6;
const FILL = '#fbf8f0', EDGE = '#9a8f78', FEATHER = '#d6ccb6', WATTLE = '#e0302c', WATTLE_EDGE = '#7a1412', TAIL = '#ece4d2', FEET = '#f5a623', FEET_EDGE = '#a35a0c';

/**
 * Chicken costume: white feather suit with scaled rows of feathers; a red wattle in comb red sits at the front of the
 * neckline (`facing`, +x = front). A fan of tail feathers rises at the back, one wing lies on the side, the other one
 * stands off at the front, and two orange feet with three toes stand on the ground. The neckline stays below the face.
 */
export const chickenbody: SkinPart = {
  id: 'chickenbody', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    // Tail feathers: drops from the lower back to [x, y], lowest first
    for (const [x, y] of [[-38, 31], [-41, 21.5], [-41, 11.5], [-37.5, 2]] as const) {
      const dx = (x + 16) * 0.24, dy = (y - 26) * 0.24;
      ctx.beginPath(); ctx.moveTo(-16, 26); ctx.bezierCurveTo(x - dx + dy, y - dy - dx, x + dy, y - dx, x, y);
      ctx.bezierCurveTo(x - dy, y + dx, x - dx - dy, y - dy + dx, -16, 26); ctx.closePath(); fillStroke(ctx, TAIL, f.tint?.edge ?? EDGE);
    }
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // scaled rows of feathers, staggered
    ctx.strokeStyle = FEATHER; ctx.lineWidth = 1.2;
    for (const [y, off] of [[12, 0], [22, 5], [32, 0], [42, 5]] as const) {
      for (let x = -42 + off; x + 10 <= 42; x += 10) { ctx.beginPath(); ctx.arc(x + 5, y - 4, 5, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); }
    }
    // neckline
    ctx.strokeStyle = edge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    // wattle at the front of the neckline; it flops from its root with the movement (#2302)
    const p = swingPath(ctx, f, [13, 2.5], [15, 8], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(13, 2.5);
    p.bezierCurveTo(18, 4, 18, 11, 15, 12); p.bezierCurveTo(12, 11, 11, 6, 13, 2.5); ctx.closePath();
    ctx.fillStyle = WATTLE; ctx.strokeStyle = WATTLE_EDGE; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    // Feet: three toes each, the outline first
    for (const [w, colour] of [[6.2, FEET_EDGE], [2.6, FEET]] as const) {
      ctx.lineWidth = w; ctx.strokeStyle = colour; ctx.beginPath();
      for (const x of [-9, 12]) { ctx.moveTo(x - 6.5, 40.3); ctx.lineTo(x, 35); ctx.lineTo(x + 6.5, 40.3); ctx.moveTo(x, 35); ctx.lineTo(x, 40.8); }
      ctx.stroke();
    }
    ctx.lineWidth = 1.8;
    // Wing on the side: root at the shoulder, feather tips pointing back and down
    ctx.beginPath(); ctx.moveTo(3, 9); ctx.bezierCurveTo(-8, 4, -25, 10, -31, 27); ctx.quadraticCurveTo(-26, 29, -23.5, 26);
    ctx.quadraticCurveTo(-23, 31, -20, 32.5); ctx.quadraticCurveTo(-16, 31, -15, 28); ctx.quadraticCurveTo(-13, 32, -10.5, 32.5); ctx.bezierCurveTo(-1, 28, 7, 19, 3, 9); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Front wing, spread from the shoulder
    ctx.beginPath(); ctx.moveTo(21, 6); ctx.bezierCurveTo(30, 0, 40, 7, 41, 23); ctx.quadraticCurveTo(38, 25.5, 35.5, 22.5);
    ctx.quadraticCurveTo(35.5, 27.5, 33, 29.5); ctx.quadraticCurveTo(29, 28.5, 28.5, 24.5); ctx.quadraticCurveTo(27, 27.5, 24.5, 27); ctx.bezierCurveTo(20, 20, 18, 12, 21, 6); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.3; ctx.beginPath();
    for (const [x0, y0, x1, y1] of [[-2, 15, -20, 24], [-1, 21, -12, 27], [30, 11, 34, 19], [26, 13, 28, 20]] as const) { ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2, y0 + 1, x1, y1); }
    ctx.stroke();
    ctx.restore();
  },
};
