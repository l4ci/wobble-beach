import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { line } from '../../drawing-primitives';

const COAT = '#fffafd', COAT_EDGE = '#a9869c', PINK = '#ff9ccb', PINK_EDGE = '#b5427f', PALE = '#ffd3e7', GOLD = '#ffd76a', GOLD_EDGE = '#a8741a';

/** Two white ears with a pink inside and a golden spiral horn above the brow; the horn leans to the front (`facing`). */
export const unicornhorn: SkinPart = {
  id: 'unicornhorn', anchor: 'head-top', swatch: GOLD,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // ears: [x, tilt], rear one first
    for (const [x, tilt] of [[-14, -0.35], [17, 0.4]] as const) {
      ctx.save(); ctx.translate(x, 5); ctx.rotate(tilt);
      ctx.beginPath(); ctx.moveTo(-7, 2); ctx.quadraticCurveTo(-10, -13, 0, -23); ctx.quadraticCurveTo(10, -13, 7, 2);
      ctx.quadraticCurveTo(0, 5, -7, 2); ctx.closePath(); fillStroke(ctx, COAT, COAT_EDGE);
      ctx.beginPath(); ctx.moveTo(-3.5, -1); ctx.quadraticCurveTo(-5, -10, 0, -17); ctx.quadraticCurveTo(5, -10, 3.5, -1); ctx.closePath();
      ctx.fillStyle = PINK; ctx.fill();
      ctx.restore();
    }
    // horn with three spiral grooves
    ctx.beginPath(); ctx.moveTo(-3.9, 1.9); ctx.lineTo(9.2, -35.5); ctx.lineTo(9.9, 4.1); ctx.quadraticCurveTo(2.4, 6.9, -3.9, 1.9); ctx.closePath();
    fillStroke(ctx, GOLD, GOLD_EDGE);
    line(ctx, -1.7, -2.8, 10, -5.5, GOLD_EDGE, 1.5); line(ctx, 1.3, -11.5, 9.9, -14.6, GOLD_EDGE, 1.5); line(ctx, 4.1, -20.1, 9.9, -23.7, GOLD_EDGE, 1.5);
    ctx.restore();
  },
};

/** Pink mane: long waves behind the head and down the back, with a parted forelock on the crown. The eyes stay clear. */
export const unicornmane: SkinPart = {
  id: 'unicornmane', anchor: 'hair', swatch: PINK,
  drawBehind(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    ctx.beginPath(); ctx.moveTo(4, -9); ctx.bezierCurveTo(-18, -14, -31, -3, -30, 9);
    ctx.quadraticCurveTo(-35, 17, -31, 22); ctx.quadraticCurveTo(-36, 30, -31, 37);
    ctx.quadraticCurveTo(-20, 37, -10, 32); ctx.lineTo(4, 6); ctx.closePath();
    fillStroke(ctx, PINK, PINK_EDGE);
    ctx.restore();
  },
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // wavy locks along the back of the head
    ctx.beginPath(); ctx.moveTo(-3, -9); ctx.bezierCurveTo(-20, -12, -30, -2, -29, 9);
    ctx.quadraticCurveTo(-34, 16, -30, 22); ctx.quadraticCurveTo(-34, 29, -29, 36);
    ctx.quadraticCurveTo(-19, 35, -19, 27); ctx.quadraticCurveTo(-14, 22, -18, 16); ctx.quadraticCurveTo(-10, 12, -7, 4);
    ctx.closePath(); fillStroke(ctx, PINK, PINK_EDGE);
    // light strands
    ctx.strokeStyle = PALE; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-12, -4); ctx.bezierCurveTo(-24, 0, -22, 10, -25, 15); ctx.quadraticCurveTo(-22, 23, -26, 30); ctx.stroke();
    // forelock
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-10, -5); ctx.quadraticCurveTo(2, -12, 16, -6); ctx.quadraticCurveTo(21, -1, 20, 7);
    ctx.quadraticCurveTo(14, 7, 12, 3); ctx.quadraticCurveTo(9, 9, 3, 9); ctx.quadraticCurveTo(3, 4, 0, 2); ctx.quadraticCurveTo(-4, 8, -11, 8);
    ctx.quadraticCurveTo(-8, 1, -10, -5); ctx.closePath(); fillStroke(ctx, PINK, PINK_EDGE);
    ctx.strokeStyle = PALE; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(4, -5); ctx.quadraticCurveTo(12, -5, 16, 1); ctx.stroke();
    ctx.restore();
  },
};

/** Swing strength of the wavy hair tail (medium). */
const TAIL = 0.8;
/** White coat with a pink belly at the front and pink hooves; a small wavy tail stands out behind the body. */
export const unicornbody: SkinPart = {
  id: 'unicornbody', anchor: 'body', swatch: COAT, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 1.8;
    const tail = swingPath(ctx, f, [-27, 19], [-37, 27], TAIL, f.facing);
    ctx.beginPath(); tail.moveTo(-24, 14); tail.bezierCurveTo(-34, 6, -41, 12, -38, 20);
    tail.quadraticCurveTo(-42, 27, -39, 35); tail.quadraticCurveTo(-33, 34, -32, 28); tail.lineTo(-24, 28); ctx.closePath();
    fillStroke(ctx, PINK, PINK_EDGE);
    ctx.strokeStyle = PALE; ctx.lineWidth = 2;
    ctx.beginPath(); tail.moveTo(-31, 13); tail.quadraticCurveTo(-37, 17, -35, 23); ctx.stroke();
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = COAT; ctx.fillRect(-42, -2, 84, 46);
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(10, 22, 18, 17, 0, 0, Math.PI * 2); fillStroke(ctx, PALE, PINK);
    // hooves
    for (const x of [-15, 15]) { ctx.beginPath(); ctx.ellipse(x, 43, 11, 7, 0, Math.PI, Math.PI * 2); ctx.closePath(); fillStroke(ctx, PINK, PINK_EDGE); }
    ctx.strokeStyle = COAT_EDGE; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-24, -1); ctx.quadraticCurveTo(0, 6, 24, -1); ctx.stroke();
    ctx.restore();
  },
};
