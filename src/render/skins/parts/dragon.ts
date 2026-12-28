import { beginBody } from '../body-transform';
import { LIMB_SWING, swingPath, tailSwing } from '../swing';
import type { PartFrame, SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { dot, polygon } from '../../drawing-primitives';

const SKIN = '#e0394f', EDGE = '#6b0f28', SCALE = '#b8213f', FIN = '#ff9d3c', FIN_EDGE = '#9a4410';
const HORN = '#fff1cf', HORN_EDGE = '#8a6a3a', BELLY = '#ffd98a', BELLY_EDGE = '#cf9440', WHITE = '#ffffff', INK = '#241a14';

/** Hood with two long horns swept back, a fin at the ear and a short round muzzle over the forehead (+x = front). */
export const dragonhood: SkinPart = {
  id: 'dragonhood', anchor: 'head-top', swatch: SKIN,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // horns: the far one in front, the near one further back; both curve up to a point
    for (const [x, y] of [[9, -2], [-9, 0]] as const) {
      ctx.beginPath(); ctx.moveTo(x - 6, y - 7); ctx.quadraticCurveTo(x - 9, y - 24, x - 23, y - 33); ctx.quadraticCurveTo(x + 5, y - 32, x + 7, y - 9); ctx.closePath(); fillStroke(ctx, HORN, HORN_EDGE);
      ctx.beginPath(); ctx.moveTo(x - 6.6, y - 14); ctx.lineTo(x + 5.6, y - 16); ctx.moveTo(x - 9.4, y - 21); ctx.lineTo(x + 2, y - 23.5); ctx.lineWidth = 1.3; ctx.stroke(); ctx.lineWidth = 1.8;
    }
    // ear fin
    ctx.beginPath(); ctx.moveTo(-19, -4); ctx.lineTo(-39, -9); ctx.quadraticCurveTo(-34, -2, -36, 3); ctx.quadraticCurveTo(-31, 4, -32, 11); ctx.quadraticCurveTo(-27, 9, -23, 13); ctx.closePath(); fillStroke(ctx, FIN, FIN_EDGE);
    ctx.beginPath(); ctx.moveTo(-23, 0); ctx.lineTo(-33, -4); ctx.moveTo(-23, 5); ctx.lineTo(-31, 5); ctx.lineWidth = 1.2; ctx.stroke(); ctx.lineWidth = 1.8;
    // hood and muzzle
    ctx.beginPath(); ctx.moveTo(-24, 18); ctx.bezierCurveTo(-30, -4, -13, -13, 3, -13); ctx.bezierCurveTo(12, -13, 17, -9, 20, -5);
    ctx.bezierCurveTo(27, -9, 36, -5, 35, 3); ctx.quadraticCurveTo(34, 8.5, 26, 8); ctx.quadraticCurveTo(10, 5, -6, 11); ctx.quadraticCurveTo(-14, 18, -24, 18); ctx.closePath();
    fillStroke(ctx, SKIN, EDGE);
    // scales at the back of the head
    ctx.strokeStyle = SCALE; ctx.lineWidth = 1.7;
    for (const [x, y] of [[-17, -1], [-9, -3], [-20, 7], [-12, 5]]) { ctx.beginPath(); ctx.arc(x, y, 3.6, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke(); }
    dot(ctx, 31, -2.4, 1.5, EDGE); dot(ctx, 25.6, -3, 1.2, EDGE);
    // eye
    dot(ctx, 8, -4, 5.4, WHITE, EDGE, 1.5); dot(ctx, 9.5, -3.6, 3.2, INK); dot(ctx, 10.7, -5, 1.2, WHITE);
    ctx.restore();
  },
};

/** Little flame in front of the mouth corner; it points forward and up (+x = front). A still drawing. */
export const dragonflame: SkinPart = {
  id: 'dragonflame', anchor: 'mouth', swatch: '#ff8a1f',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale); ctx.lineJoin = 'round'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(4, 5); ctx.quadraticCurveTo(4, 0.5, 8.5, -1); ctx.quadraticCurveTo(12, -2.5, 12, -6.5); ctx.quadraticCurveTo(17.5, -3, 17.4, 3);
    ctx.bezierCurveTo(17.4, 9, 13, 11.5, 9.5, 10.6); ctx.quadraticCurveTo(5, 9.6, 4, 5); ctx.closePath(); fillStroke(ctx, '#ff8a1f', '#a53a08');
    ctx.beginPath(); ctx.moveTo(6.6, 5.4); ctx.quadraticCurveTo(8, 3, 10.4, 2.4); ctx.quadraticCurveTo(12.6, 1.4, 13, -0.6); ctx.quadraticCurveTo(15.6, 2, 14.8, 5); ctx.quadraticCurveTo(13.6, 8.8, 10, 8.6); ctx.quadraticCurveTo(7.4, 8, 6.6, 5.4); ctx.closePath();
    ctx.fillStyle = '#ffe071'; ctx.fill();
    ctx.restore();
  },
};

/** Swing strength of the thick tail. */
const TAIL = 0.6;

/** Small bat-like wing that rises from the shoulder; `s` is the side (-1 near, at the back; 1 far, in front). */
function wing(ctx: CanvasRenderingContext2D, f: PartFrame, s: 1 | -1): void {
  const p = swingPath(ctx, f, [22, 6], [34, -4], LIMB_SWING, f.facing === s ? 1 : -1);
  ctx.save(); ctx.scale(s, 1);
  ctx.beginPath(); p.moveTo(16, 6); p.quadraticCurveTo(26, -13, 41, -14.5); p.quadraticCurveTo(38.5, -7, 41.5, 1); p.quadraticCurveTo(35, 0, 34.5, 9); p.quadraticCurveTo(29, 7, 25, 15); p.lineTo(16, 16); ctx.closePath(); fillStroke(ctx, FIN, FIN_EDGE);
  ctx.beginPath(); p.moveTo(20, 6); p.quadraticCurveTo(29, -7, 38, -10.5); p.moveTo(21, 7.5); p.quadraticCurveTo(30, 0, 37, 0); p.moveTo(21, 9); p.quadraticCurveTo(28, 5, 32, 7); ctx.lineWidth = 1.3; ctx.stroke();
  ctx.restore();
}

/** Scaly suit with a golden belly; two small wings and a tail with a pointed tip stand out behind the body (+x = front). */
export const dragonbody: SkinPart = {
  id: 'dragonbody', anchor: 'body', swatch: SKIN, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    wing(ctx, f, 1); wing(ctx, f, -1);
    const tail = swingPath(ctx, tailSwing(f), [-24, 26], [-36, 30], TAIL, f.facing);
    tail.rigid(-38, 23, () => polygon(ctx, [-32.5, 24, -41.5, 27, -37.5, 15], FIN, FIN_EDGE, 1.6));
    ctx.beginPath(); tail.moveTo(-22, 23); tail.quadraticCurveTo(-31, 31, -36, 23); tail.lineTo(-40, 25); tail.quadraticCurveTo(-38, 39, -14, 38); ctx.closePath(); fillStroke(ctx, SKIN, EDGE);
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f);
    ctx.fillStyle = SKIN; ctx.fillRect(-42, -2, 84, 46);
    ctx.strokeStyle = SCALE;
    for (const [y, off] of [[8, 0], [16, 5], [24, 0], [32, 5], [40, 0]] as const) for (let x = -42 + off; x + 10 <= 42; x += 10) { ctx.beginPath(); ctx.arc(x + 5, y - 2, 4.6, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke(); }
    // belly plates
    ctx.beginPath(); ctx.moveTo(-6, -4); ctx.bezierCurveTo(-13, 16, -11, 34, -3, 44); ctx.lineTo(25, 44); ctx.bezierCurveTo(31, 30, 30, 12, 24, -4); ctx.closePath(); ctx.lineWidth = 1.5; fillStroke(ctx, BELLY, BELLY_EDGE);
    ctx.save(); ctx.clip();
    for (const y of [7, 15, 23, 31, 39]) { ctx.beginPath(); ctx.moveTo(-14, y); ctx.quadraticCurveTo(10, y + 5, 32, y); ctx.stroke(); }
    ctx.restore();
    ctx.restore();
  },
};
