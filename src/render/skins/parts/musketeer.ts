import { applyBodyTransform } from '../body-transform';
import { applyBeardFrame } from '../beard-frame';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { dot, line } from '../../drawing-primitives';

const FELT = '#5b4032', FELT_EDGE = '#2a1a12', FELT_LIGHT = '#7b5a48', GOLD = '#f4c64e', GOLD_EDGE = '#7d5a10';
const PLUME = '#fffaf0', PLUME_EDGE = '#8f8a9a', BEARD = '#6b4423', BEARD_EDGE = '#33200f';
const BLUE = '#2f62c9', BLUE_EDGE = '#142c66', LACE = '#fffdf8', LACE_EDGE = '#97a0b5';
/** The plume lies along the brim: well below medium, as the other hat feathers. */
const STRENGTH = 0.5;

/** Wide felt hat: brim low at the back and turned up at the front, with a long plume from the band to the back. */
export const musketeerhat: SkinPart = {
  id: 'musketeerhat', anchor: 'head-top', swatch: FELT, swing: STRENGTH,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // crown
    ctx.beginPath(); ctx.moveTo(-20, 8); ctx.bezierCurveTo(-22, -10, -15, -20, 0, -20); ctx.bezierCurveTo(14, -20, 20, -11, 19, 5); ctx.closePath();
    fillStroke(ctx, FELT, FELT_EDGE);
    // band
    ctx.beginPath(); ctx.moveTo(-20.6, 0); ctx.quadraticCurveTo(0, 3, 19.6, -4); ctx.lineTo(19.6, 3); ctx.quadraticCurveTo(0, 9, -20, 7); ctx.closePath();
    ctx.lineWidth = 1.3; fillStroke(ctx, GOLD, GOLD_EDGE);
    // brim
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-45, 7); ctx.quadraticCurveTo(-26, 0, -14, 5); ctx.quadraticCurveTo(4, 8, 17, 0); ctx.quadraticCurveTo(26, -7, 40, -13);
    ctx.quadraticCurveTo(39, 1, 24, 7.5); ctx.quadraticCurveTo(2, 14.5, -22, 14); ctx.quadraticCurveTo(-37, 15, -45, 7); ctx.closePath();
    fillStroke(ctx, FELT, FELT_EDGE);
    ctx.beginPath(); ctx.moveTo(-39, 8); ctx.quadraticCurveTo(-24, 11, -8, 10.5); ctx.quadraticCurveTo(20, 9, 35, -6); ctx.strokeStyle = FELT_LIGHT; ctx.lineWidth = 1.5; ctx.stroke();
    // plume
    const p = swingPath(ctx, f, [-6, -14], [-24, -22], STRENGTH, f.facing as 1 | -1);
    ctx.lineWidth = 1.4;
    ctx.beginPath(); p.moveTo(14, 0); p.quadraticCurveTo(12, -12, 5, -17); p.quadraticCurveTo(4, -25, -5, -25); p.quadraticCurveTo(-8, -33, -18, -30);
    p.quadraticCurveTo(-24, -37, -32, -31); p.quadraticCurveTo(-42, -31, -43, -21); p.quadraticCurveTo(-45, -11, -36, -9);
    p.quadraticCurveTo(-38, -15, -32, -17); p.quadraticCurveTo(-27, -11, -20, -14); p.quadraticCurveTo(-12, -9, -7, -11); p.quadraticCurveTo(4, -9, 14, 0); ctx.closePath();
    fillStroke(ctx, PLUME, PLUME_EDGE);
    ctx.beginPath(); p.moveTo(12, -3); p.quadraticCurveTo(-4, -20, -34, -23); ctx.lineWidth = 1.2; ctx.stroke();
    dot(ctx, 13, -1, 3.4, GOLD, GOLD_EDGE, 1.3);
    ctx.restore();
  },
};

/** Turned-up moustache and pointed chin beard; the mouth between them stays free. Both sit in the mouth slot, so they are one item. */
export const musketeerbeard: SkinPart = {
  id: 'musketeerbeard', anchor: 'mouth', swatch: BEARD, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBeardFrame(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 1.2;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(0, -4); ctx.quadraticCurveTo(s * 7, -5, s * 12, -2.5); ctx.quadraticCurveTo(s * 15.5, -2, s * 16, -5);
      ctx.quadraticCurveTo(s * 17.5, 1, s * 12, 1.4); ctx.quadraticCurveTo(s * 5, 1.4, 0, -0.6); ctx.closePath(); fillStroke(ctx, BEARD, BEARD_EDGE);
    }
    ctx.beginPath(); ctx.moveTo(-7.5, 5.5); ctx.quadraticCurveTo(0, 9.5, 7.5, 5.5); ctx.quadraticCurveTo(6, 11.5, 0, 14.4); ctx.quadraticCurveTo(-6, 11.5, -7.5, 5.5); ctx.closePath();
    fillStroke(ctx, BEARD, BEARD_EDGE);
    ctx.restore();
  },
};

/** Blue tabard with a light cross and gold trim under a wide lace collar. */
export const musketeertabard: SkinPart = {
  id: 'musketeertabard', anchor: 'body', swatch: BLUE, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = BLUE; ctx.fillRect(-42, -2, 84, 46);
    // side seams of the loose front panel, gold hem
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 20, 4); ctx.quadraticCurveTo(s * 20, 24, s * 25, 42); ctx.strokeStyle = GOLD; ctx.lineWidth = 2.4; ctx.stroke(); }
    line(ctx, -40, 37, 40, 37, GOLD, 2.6); line(ctx, -40, 39.2, 40, 39.2, BLUE_EDGE, 1.2);
    // cross with flared, rounded ends
    for (let k = 0; k < 4; k++) {
      ctx.save(); ctx.translate(0, 24.5); ctx.rotate(k * Math.PI / 2); ctx.scale(0.92, 0.92);
      ctx.beginPath(); ctx.moveTo(-1.8, 1); ctx.lineTo(-1.8, -6); ctx.quadraticCurveTo(-5, -7, -4.2, -10); ctx.quadraticCurveTo(-1.8, -9.4, 0, -12.4);
      ctx.quadraticCurveTo(1.8, -9.4, 4.2, -10); ctx.quadraticCurveTo(5, -7, 1.8, -6); ctx.lineTo(1.8, 1); ctx.closePath(); ctx.fillStyle = LACE; ctx.fill(); ctx.restore();
    }
    dot(ctx, 0, 24.5, 2.4, GOLD, GOLD_EDGE, 1);
    // lace collar: scalloped edge with small holes
    ctx.beginPath(); ctx.moveTo(-34, -6); ctx.lineTo(-31, 2);
    for (let k = 0; k < 7; k++) { const x = -31 + k * 62 / 7, x2 = x + 62 / 7, y = (v: number) => 9.5 - 7.5 * (v / 31) ** 2; ctx.quadraticCurveTo((x + x2) / 2, y((x + x2) / 2) + 5.5, x2, y(x2)); }
    ctx.lineTo(34, -6); ctx.quadraticCurveTo(0, 3, -34, -6); ctx.closePath(); ctx.lineWidth = 1.3; fillStroke(ctx, LACE, LACE_EDGE);
    for (let k = 0; k < 7; k++) { const x = -31 + (k + 0.5) * 62 / 7; dot(ctx, x, 7.6 - 7.5 * (x / 31) ** 2, 1.1, LACE_EDGE); }
    ctx.restore();
  },
};
