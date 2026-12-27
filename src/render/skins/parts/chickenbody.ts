import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';
import { LIMB_SWING, tailSwing } from './limbs';

/** Swing strength of the wattle: a short flap of skin, so low. */
const STRENGTH = 0.6;
/** Swing strength of the tail feathers: a stiff fan. */
const TAIL_SWING = 0.5;
const FILL = '#fbf8f0', EDGE = '#9a8f78', FEATHER = '#d6ccb6', WATTLE = '#e0302c', WATTLE_EDGE = '#7a1412', TAIL = '#ece4d2', FEET = '#f5a623', FEET_EDGE = '#a35a0c';

/** Wing spread from the shoulder with three feather tips; `s` is the side (-1 near, at the back; 1 far, in front). */
function wing(ctx: CanvasRenderingContext2D, f: PartFrame, s: 1 | -1, fill: string, edge: string): void {
  ctx.save(); ctx.scale(s, 1); ctx.lineWidth = 1.8;
  const p = swingPath(ctx, f, [22, 8], [33, 19], LIMB_SWING, f.facing === s ? 1 : -1);
  ctx.beginPath(); p.moveTo(21, 6); p.bezierCurveTo(30, 0, 40, 7, 41, 23); p.quadraticCurveTo(38, 25.5, 35.5, 22.5);
  p.quadraticCurveTo(35.5, 27.5, 33, 29.5); p.quadraticCurveTo(29, 28.5, 28.5, 24.5); p.quadraticCurveTo(27, 27.5, 24.5, 27); p.bezierCurveTo(20, 20, 18, 12, 21, 6); ctx.closePath();
  fillStroke(ctx, fill, edge);
  ctx.lineWidth = 1.3; ctx.beginPath(); p.moveTo(30, 11); p.quadraticCurveTo(32, 12, 34, 19); p.moveTo(26, 13); p.quadraticCurveTo(27, 14, 28, 20); ctx.stroke();
  ctx.restore();
}

/**
 * Chicken costume: white feather suit with scaled rows of feathers; a red wattle in comb red sits at the front of the
 * neckline (`facing`, +x = front). A fan of tail feathers sticks out low at the back, a wing stands off on each side, and
 * two orange feet with three toes stand on the ground. The neckline stays below the face.
 */
export const chickenbody: SkinPart = {
  id: 'chickenbody', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const tail = swingPath(ctx, tailSwing(f), [-18, 28], [-32, 35], TAIL_SWING, f.facing);
    // Tail feathers: drops from the lower back to [x, y], lowest first
    for (const [x, y] of [[-30, 41], [-37, 37], [-40.5, 30.5]] as const) {
      const dx = (x + 16) * 0.24, dy = (y - 26) * 0.24;
      ctx.beginPath(); tail.moveTo(-16, 26); tail.bezierCurveTo(x - dx + dy, y - dy - dx, x + dy, y - dx, x, y);
      tail.bezierCurveTo(x - dy, y + dx, x - dx - dy, y - dy + dx, -16, 26); ctx.closePath(); fillStroke(ctx, TAIL, f.tint?.edge ?? EDGE);
    }
    wing(ctx, f, 1, f.tint?.fill ?? FILL, f.tint?.edge ?? EDGE);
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
    wing(ctx, f, -1, fill, edge);
    ctx.restore();
  },
};
