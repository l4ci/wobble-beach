import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { line } from '../../drawing-primitives';
import { overalls } from './overalls';

const STRAW = '#f2cf6b', EDGE = '#8f6419', WEAVE = '#cfa03c', BAND = '#c8453a', BAND_EDGE = '#6e1f1a';
const SHIRT = '#fff4ea', CHECK = '#e4604f', CROSS = '#b93a30', SEAM = '#7d231d';

/** Working hat of straw: a tall dented crown, a red band and a wide brim with torn ends (+x = front). No flowers, unlike the Midsummer hat. */
export const farmerhat: SkinPart = {
  id: 'farmerhat', anchor: 'head-top', swatch: STRAW,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // loose straws at the brim
    for (const [x, y, x2, y2] of [[-40, 6, -46, 3], [-39, 8, -45, 10], [39, 2, 45, -2], [40, 4, 46, 5]]) line(ctx, x, y, x2, y2, EDGE, 1.8);
    // crown with a dent
    ctx.beginPath(); ctx.moveTo(-19, 4); ctx.bezierCurveTo(-21, -12, -20, -25, -10, -26); ctx.quadraticCurveTo(-1, -26, 1, -21); ctx.quadraticCurveTo(5, -28, 13, -25); ctx.bezierCurveTo(21, -21, 19, -8, 19, 3); ctx.closePath(); fillStroke(ctx, STRAW, EDGE);
    ctx.strokeStyle = WEAVE; ctx.lineWidth = 1.2; ctx.beginPath();
    for (const y of [-18, -12.5, -7]) { ctx.moveTo(-17.5, y + 1); ctx.quadraticCurveTo(0, y - 3, 17, y); }
    for (const x of [-11, -3, 5, 12]) { ctx.moveTo(x, -20); ctx.lineTo(x * 1.12, -4); }
    ctx.stroke();
    // band
    ctx.beginPath(); ctx.moveTo(-19.4, -5); ctx.quadraticCurveTo(0, -9.5, 19.3, -6); ctx.lineTo(19, 2); ctx.lineTo(-19, 3); ctx.closePath(); ctx.lineWidth = 1.4; fillStroke(ctx, BAND, BAND_EDGE);
    // brim
    ctx.beginPath(); ctx.moveTo(-42, 7); ctx.quadraticCurveTo(-32, -2, -18, 0.5); ctx.quadraticCurveTo(0, 3, 18, -0.5); ctx.quadraticCurveTo(33, -4, 42, 2.5);
    ctx.quadraticCurveTo(30, 8.5, 17, 7.5); ctx.quadraticCurveTo(0, 11, -17, 11); ctx.quadraticCurveTo(-31, 14.5, -42, 7); ctx.closePath(); ctx.lineWidth = 1.8; fillStroke(ctx, STRAW, EDGE);
    ctx.strokeStyle = WEAVE; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-36, 6.4); ctx.quadraticCurveTo(-28, 3, -17, 4.8); ctx.quadraticCurveTo(0, 7, 17, 3.2); ctx.quadraticCurveTo(28, 1, 36, 2.6); ctx.stroke();
    ctx.restore();
  },
};

/** Stalk of straw that hangs from the mouth corner, with an ear of grain at its end (+x = front). */
export const farmerstraw: SkinPart = {
  id: 'farmerstraw', anchor: 'mouth', swatch: STRAW, mouth: 'closed',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const stalk = (ink: string, width: number): void => { ctx.beginPath(); ctx.moveTo(2, 3.8); ctx.quadraticCurveTo(7, 5.4, 11, 2); ctx.strokeStyle = ink; ctx.lineWidth = width; ctx.stroke(); };
    stalk(EDGE, 3.2); stalk(STRAW, 1.5);
    // ear: bristles, then slim grains in pairs along the stalk
    line(ctx, 13, -1, 13.2, -7, EDGE, 0.9); line(ctx, 14, -1.6, 17.4, -6.8, EDGE, 0.9); line(ctx, 14, -0.4, 18, -2.6, EDGE, 0.9);
    ctx.lineWidth = 0.9;
    for (const [x, y] of [[14.6, -2.2], [12.6, 0.2], [10.6, 2.4]] as const) for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + s * 1, y + s * 0.9, 2.5, 1.15, -0.86 + s * 0.42, 0, Math.PI * 2); fillStroke(ctx, STRAW, EDGE); }
    ctx.restore();
  },
};

/** Red checked shirt under the existing denim overalls: both need the body slot, so they are one item. */
export const farmeroveralls: SkinPart = {
  id: 'farmeroveralls', anchor: 'body', swatch: CHECK, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineCap = 'butt';
    ctx.fillStyle = SHIRT; ctx.fillRect(-42, -2, 84, 46);
    ctx.fillStyle = CHECK;
    for (let x = -40; x < 40; x += 10) ctx.fillRect(x, -2, 5, 46);
    for (let y = 1; y < 26; y += 10) ctx.fillRect(-42, y, 84, 5);
    ctx.fillStyle = CROSS;
    for (let x = -40; x < 40; x += 10) for (let y = 1; y < 26; y += 10) ctx.fillRect(x, y, 5, 5);
    // collar points
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 1, -3); ctx.lineTo(s * 14, -3); ctx.lineTo(s * 8, 5.5); ctx.closePath(); ctx.lineWidth = 1.3; fillStroke(ctx, SHIRT, SEAM); }
    ctx.restore();
    overalls.draw(ctx, { ...f, tint: undefined });
  },
};
