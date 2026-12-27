import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { PartFrame, SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { LIMB_SWING, tailSwing } from './limbs';
import { dot } from '../../drawing-primitives';

const PINK = '#ff7d8f', EDGE = '#a82a4b', DEEP = '#ee5273', PALE = '#ffb9bd';
const BEAK = '#fff1e2', BEAK_EDGE = '#6e4650', TIP = '#2a2430', EYE = '#ffd84a';

/** Coral hood with a tuft at the back and a thick beak that bends down to a black tip in front of the forehead (+x = front). */
export const flamingohood: SkinPart = {
  id: 'flamingohood', anchor: 'head-top', swatch: PINK,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // tuft
    ctx.beginPath(); ctx.moveTo(-7, -8); ctx.quadraticCurveTo(-13, -22, -27, -20); ctx.quadraticCurveTo(-22, -15, -21, -11); ctx.quadraticCurveTo(-29, -12, -36, -6);
    ctx.quadraticCurveTo(-28, -4, -23, 3); ctx.closePath(); fillStroke(ctx, DEEP, EDGE);
    // hood
    ctx.beginPath(); ctx.moveTo(-24, 18); ctx.bezierCurveTo(-29, -4, -13, -12, 3, -12); ctx.bezierCurveTo(16, -12, 23, -5, 23, 6);
    ctx.quadraticCurveTo(8, 5, -6, 11); ctx.quadraticCurveTo(-14, 18, -24, 18); ctx.closePath(); fillStroke(ctx, PINK, EDGE);
    ctx.strokeStyle = PALE; ctx.lineWidth = 2;
    for (const [x, y] of [[-17, 6], [-10, 0], [-18, -1]]) { ctx.beginPath(); ctx.moveTo(x - 3, y - 2); ctx.quadraticCurveTo(x - 2, y + 2, x + 3, y + 1); ctx.stroke(); }
    // beak: straight root, then a sharp bend down
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(18, -8); ctx.bezierCurveTo(32, -12, 45, -6, 44, 7); ctx.quadraticCurveTo(43, 14, 37, 17.4); ctx.quadraticCurveTo(35, 10, 30, 8); ctx.quadraticCurveTo(24, 6, 18, 4); ctx.closePath();
    fillStroke(ctx, BEAK, BEAK_EDGE);
    ctx.beginPath(); ctx.moveTo(43.4, 1.5); ctx.quadraticCurveTo(45, 12, 37, 17.4); ctx.quadraticCurveTo(35.5, 11, 31.5, 8.6); ctx.quadraticCurveTo(38, 6.5, 43.4, 1.5); ctx.closePath(); fillStroke(ctx, TIP, TIP);
    ctx.beginPath(); ctx.moveTo(20, -1); ctx.quadraticCurveTo(31, -2, 37, 5); ctx.strokeStyle = BEAK_EDGE; ctx.lineWidth = 1.3; ctx.stroke();
    // eye
    dot(ctx, 10, -3, 4.4, EYE, EDGE, 1.4); dot(ctx, 11, -3, 2.3, TIP); dot(ctx, 11.8, -3.9, 0.8, '#ffffff');
    ctx.restore();
  },
};

/** Swing strength of the tail feathers: a stiff fan. */
const TAIL = 0.5;

/** Wing with long feathers, spread from the shoulder; `s` is the side (-1 near, at the back; 1 far, in front). */
function wing(ctx: CanvasRenderingContext2D, f: PartFrame, s: 1 | -1): void {
  const p = swingPath(ctx, f, [22, 8], [33, 20], LIMB_SWING, f.facing === s ? 1 : -1);
  ctx.save(); ctx.scale(s, 1); ctx.lineWidth = 1.7;
  ctx.beginPath(); p.moveTo(20, 6); p.bezierCurveTo(30, -1, 41, 6, 41.5, 25); p.quadraticCurveTo(38.5, 27.5, 36, 24.5);
  p.quadraticCurveTo(36, 31, 33, 33.5); p.quadraticCurveTo(29.5, 31.5, 28.8, 27); p.quadraticCurveTo(27, 31, 24, 30.5); p.bezierCurveTo(19, 23, 17, 13, 20, 6); ctx.closePath();
  fillStroke(ctx, DEEP, EDGE);
  ctx.strokeStyle = PALE; ctx.lineWidth = 1.5;
  ctx.beginPath(); p.moveTo(29.5, 9); p.quadraticCurveTo(34.5, 12, 35.5, 20); p.moveTo(25, 12); p.quadraticCurveTo(28.5, 15, 29.5, 22); ctx.stroke();
  ctx.restore();
}

/** Feather suit in coral pink: rows of feathers, a wing on each side and tail feathers behind the body (+x = front). */
export const flamingobody: SkinPart = {
  id: 'flamingobody', anchor: 'body', swatch: PINK, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round'; ctx.lineWidth = 1.7;
    const tail = swingPath(ctx, tailSwing(f), [-20, 20], [-35, 26], TAIL, f.facing);
    for (const [y, tip, c] of [[24, 33, PINK], [15, 22, DEEP], [7, 10, PINK]] as const) {
      ctx.beginPath(); tail.moveTo(-18, y - 6); tail.quadraticCurveTo(-33, y - 8, -41, tip - 4); tail.quadraticCurveTo(-36, tip + 7, -18, y + 9); ctx.closePath(); fillStroke(ctx, c, EDGE);
    }
    wing(ctx, f, 1);
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = PINK; ctx.fillRect(-42, -2, 84, 46);
    // staggered feather rows
    ctx.strokeStyle = PALE; ctx.lineWidth = 1.8;
    for (const [y, off] of [[10, 0], [19, 6], [28, 0], [37, 6]] as const) for (let x = -42 + off; x + 12 <= 42; x += 12) { ctx.beginPath(); ctx.arc(x + 6, y - 2, 5.4, 0.12 * Math.PI, 0.88 * Math.PI); ctx.stroke(); }
    ctx.lineWidth = 1.5;
    // ruff at the neck
    ctx.beginPath(); ctx.moveTo(-34, -6);
    for (let k = 0; k < 7; k++) { const x = -30 + k * 60 / 7, x2 = x + 60 / 7, y = (v: number) => 6 - 5 * (v / 30) ** 2; if (k === 0) ctx.lineTo(x, y(x)); ctx.quadraticCurveTo((x + x2) / 2, y((x + x2) / 2) + 6, x2, y(x2)); }
    ctx.lineTo(34, -6); ctx.quadraticCurveTo(0, 3, -34, -6); ctx.closePath(); ctx.lineWidth = 1.4; fillStroke(ctx, PALE, EDGE);
    ctx.restore();
  },
  drawOver(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    wing(ctx, f, -1);
    ctx.restore();
  },
};
