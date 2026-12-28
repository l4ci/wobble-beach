import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { wrapBand } from '../wrap-band';
import { beginHat, fillStroke } from './hat';

const CLOTH = '#fbfaf5', EDGE = '#6b7280', FOLD = '#c9ced6', BELT = '#26262c', BELT_EDGE = '#0e0e12', BELT_LIGHT = '#5a5a66';

/** Swing strength of the long band ends. */
const ENDS = 1;

/** White cotton band low on the forehead with two long ends at the back (+x = front). */
export const karateband: SkinPart = {
  id: 'karateband', anchor: 'head-top', swatch: CLOTH, swing: ENDS,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.6);
    const p = swingPath(ctx, f, [-23, 9], [-34, 29], ENDS, f.facing);
    ctx.beginPath(); p.moveTo(-23, 7); p.quadraticCurveTo(-33, 9, -41, 17); p.lineTo(-37, 22); p.quadraticCurveTo(-30, 15, -22, 13); ctx.closePath(); fillStroke(ctx, CLOTH, EDGE);
    ctx.beginPath(); p.moveTo(-24, 8); p.quadraticCurveTo(-32, 17, -34, 30); p.lineTo(-28, 31); p.quadraticCurveTo(-26, 20, -20, 13); ctx.closePath(); fillStroke(ctx, CLOTH, EDGE);
    ctx.beginPath(); ctx.moveTo(-24, 6); ctx.quadraticCurveTo(0, -2, 25, 5); ctx.lineTo(26, 12); ctx.quadraticCurveTo(0, 5, -24, 13); ctx.closePath(); fillStroke(ctx, CLOTH, EDGE);
    ctx.strokeStyle = FOLD; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-17, 8); ctx.quadraticCurveTo(0, 2.5, 19, 7.5); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(-23.5, 9.5, 3.4, 4.2, 0, 0, Math.PI * 2); ctx.lineWidth = 1.6; fillStroke(ctx, CLOTH, EDGE);
    ctx.restore();
  },
};

/** Swing strength of the two belt ends. */
const KNOT = 0.8;

/** White karate suit: jacket crossed over the chest, trousers and a black belt with a knot and two hanging ends (+x = front). */
export const karatesuit: SkinPart = {
  id: 'karatesuit', anchor: 'body', swatch: CLOTH, clipToBody: true, swing: KNOT,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.5;
    // jacket, open in a V at the neck
    ctx.beginPath(); ctx.moveTo(-42, -7); ctx.lineTo(-11, -7); ctx.lineTo(5, 13); ctx.lineTo(18, -7); ctx.lineTo(42, -7); ctx.lineTo(42, 44); ctx.lineTo(-42, 44); ctx.closePath(); fillStroke(ctx, CLOTH, EDGE);
    ctx.beginPath(); ctx.moveTo(18, -7); ctx.lineTo(24, -7); ctx.lineTo(6, 20); ctx.lineTo(2, 14); ctx.closePath(); fillStroke(ctx, CLOTH, EDGE);
    ctx.beginPath(); ctx.moveTo(-17, -7); ctx.lineTo(-10, -7); ctx.lineTo(17, 26); ctx.lineTo(9, 26); ctx.closePath(); fillStroke(ctx, CLOTH, EDGE);
    ctx.strokeStyle = FOLD; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-24, 8); ctx.lineTo(-19, 16); ctx.moveTo(27, 10); ctx.lineTo(22, 17); ctx.moveTo(-18, 36); ctx.lineTo(-20, 42); ctx.moveTo(22, 35); ctx.lineTo(23, 41); ctx.stroke();
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(3, 32); ctx.lineTo(3, 44); ctx.stroke();
    ctx.fillStyle = BELT; ctx.strokeStyle = BELT_EDGE; wrapBand(ctx, f, 23, 29.5, 40);
    const p = swingPath(ctx, f, [4, 27], [4, 42], KNOT, f.facing);
    for (const [a, b] of [[-7, -2], [11, 6]]) { ctx.beginPath(); p.moveTo(3, 26); p.lineTo(a, 40); p.lineTo(a + (a < 3 ? 5.5 : -5.5), 42); p.lineTo(b + 4, 27); ctx.closePath(); fillStroke(ctx, BELT, BELT_EDGE); }
    ctx.beginPath(); ctx.roundRect(-1, 22, 9, 8.5, 2.5); fillStroke(ctx, BELT, BELT_EDGE);
    ctx.strokeStyle = BELT_LIGHT; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(1.5, 24.5); ctx.lineTo(5, 24.5); ctx.moveTo(-20, 25.5); ctx.lineTo(-9, 25.5); ctx.stroke();
    ctx.restore();
  },
};
