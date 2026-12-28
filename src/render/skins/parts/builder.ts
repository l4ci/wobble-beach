import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { line, polygon } from '../../drawing-primitives';

const HAT = '#ffcb1f', HAT_EDGE = '#7d5200', HAT_LIGHT = '#fff0a3', HAT_DARK = '#e6a400';
const VEST = '#cdf03a', VEST_EDGE = '#4f6a0c', TAPE = '#f3f6fa', TAPE_EDGE = '#ff7a2b', SHIRT = '#3f5f8f';
const LEATHER = '#a5682f', LEATHER_EDGE = '#4f2c0e', STEEL = '#c9d3de', STEEL_EDGE = '#46515f', GRIP = '#d9483b';

/** Yellow safety helmet: round shell with three ribs and a short peak in front (+x = front). No sign on it. */
export const hardhat: SkinPart = {
  id: 'hardhat', anchor: 'head-top', swatch: HAT,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // shell
    ctx.beginPath(); ctx.moveTo(-27, 8); ctx.bezierCurveTo(-28, -14, -14, -22, 1, -22); ctx.bezierCurveTo(16, -22, 26, -12, 26, 4); ctx.closePath(); fillStroke(ctx, HAT, HAT_EDGE);
    ctx.beginPath(); ctx.moveTo(-21, -2); ctx.quadraticCurveTo(-19, -11, -12, -15); ctx.strokeStyle = HAT_LIGHT; ctx.lineWidth = 3; ctx.stroke();
    // ribs: a high one on the crown, one at each side
    ctx.beginPath(); ctx.moveTo(-6, 2); ctx.bezierCurveTo(-7, -12, -6, -26, 1, -26); ctx.bezierCurveTo(9, -26, 10, -12, 9, 0); ctx.closePath(); ctx.lineWidth = 1.8; fillStroke(ctx, HAT, HAT_EDGE);
    line(ctx, 1.5, -21, 2, -4, HAT_DARK, 2);
    ctx.strokeStyle = HAT_EDGE; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-14, 4); ctx.quadraticCurveTo(-16, -8, -11, -17); ctx.moveTo(16, 0); ctx.quadraticCurveTo(18, -9, 14, -16.5); ctx.stroke();
    // rim with the peak
    ctx.beginPath(); ctx.moveTo(-31, 7.5); ctx.quadraticCurveTo(-30, 3.5, -25, 3.5); ctx.quadraticCurveTo(0, -1, 25, 0); ctx.quadraticCurveTo(38, 0.5, 41, 6); ctx.quadraticCurveTo(30, 6.4, 18, 6.4); ctx.quadraticCurveTo(-6, 7.4, -25, 12.6); ctx.quadraticCurveTo(-31, 12.8, -31, 7.5); ctx.closePath();
    ctx.lineWidth = 1.8; fillStroke(ctx, HAT, HAT_EDGE);
    ctx.restore();
  },
};

/** Bright yellow-green safety vest with reflecting tape over a blue shirt, and a tool belt with a hammer and a spanner. One item, because vest and belt share the body slot. */
export const buildervest: SkinPart = {
  id: 'buildervest', anchor: 'body', swatch: VEST, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f);
    ctx.fillStyle = SHIRT; ctx.fillRect(-42, -2, 84, 46);
    // two halves of the vest, open at the neck
    for (const x of [[-42, -4, -7, -4, 4, 15, 4, 32, -42, 32], [42, -4, 17, -4, 6, 15, 6, 32, 42, 32]]) polygon(ctx, x, VEST, VEST_EDGE, 1.5);
    // tape: one band around, one over each shoulder
    ctx.lineCap = 'butt';
    for (const [x, x2] of [[-19, -18], [25, 24]]) { line(ctx, x, -4, x2, 14, TAPE_EDGE, 6.6); line(ctx, x, -4, x2, 14, TAPE, 4.6); }
    line(ctx, -42, -4, -7, -4, VEST_EDGE, 1.5); line(ctx, 17, -4, 42, -4, VEST_EDGE, 1.5);
    for (const [ink, width] of [[TAPE_EDGE, 7], [TAPE, 5]] as const) { ctx.beginPath(); ctx.moveTo(-42, 13); ctx.quadraticCurveTo(0, 19, 42, 13); ctx.strokeStyle = ink; ctx.lineWidth = width; ctx.stroke(); }
    line(ctx, 5, 14, 5, 28, VEST_EDGE, 1.6);
    // belt with a buckle
    ctx.translate(0, -2.5);
    ctx.lineCap = 'round'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-42, 25); ctx.quadraticCurveTo(0, 32, 42, 25); ctx.lineTo(42, 31.5); ctx.quadraticCurveTo(0, 38.5, -42, 31.5); ctx.closePath(); fillStroke(ctx, LEATHER, LEATHER_EDGE);
    ctx.beginPath(); ctx.roundRect(0.5, 27.4, 9, 8.4, 1.6); fillStroke(ctx, HAT, HAT_EDGE);
    // hammer in a loop, spanner in a pouch
    line(ctx, -13.5, 26, -13.5, 41, LEATHER_EDGE, 5); line(ctx, -13.5, 26, -13.5, 41, GRIP, 2.4);
    ctx.beginPath(); ctx.roundRect(-20, 21, 13, 5.6, 1.6); ctx.lineWidth = 1.4; fillStroke(ctx, STEEL, STEEL_EDGE);
    line(ctx, 19, 24, 19, 34, STEEL_EDGE, 4.8); line(ctx, 19, 24, 19, 34, STEEL, 2.2);
    ctx.beginPath(); ctx.arc(19, 22, 4, -0.9, Math.PI + 0.9); ctx.lineTo(17.4, 21.6); ctx.lineTo(20.6, 21.6); ctx.closePath(); fillStroke(ctx, STEEL, STEEL_EDGE);
    ctx.beginPath(); ctx.roundRect(13, 28.5, 12, 11, 2); fillStroke(ctx, LEATHER, LEATHER_EDGE); line(ctx, 14.5, 32, 23.5, 32, LEATHER_EDGE, 1.1);
    ctx.restore();
  },
};
