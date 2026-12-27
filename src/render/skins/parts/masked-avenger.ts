import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, wrapBand } from '../wrap-band';
import { beginHat, fillStroke } from './hat';
import { dot, line, polygon } from '../../drawing-primitives';

const BLACK = '#2a2833', EDGE = '#0b0a10', SHEEN = '#5b586b', SILVER = '#d9dee6';
const SASH = '#c22f3d', SASH_EDGE = '#5f111b', LINING = '#7d1f2d';
/** Swing strength of the cape: wide cloth, as the hero cape. */
const STRENGTH = 0.8;

/** Black hat with a low flat crown, a straight brim and a band of silver discs. */
export const avengerhat: SkinPart = {
  id: 'avengerhat', anchor: 'head-top', swatch: BLACK,
  draw(ctx, f) {
    beginHat(ctx, f, false, 1.8);
    ctx.beginPath(); ctx.ellipse(0, 7, 42, 6.8, 0, 0, Math.PI * 2); fillStroke(ctx, BLACK, EDGE);
    ctx.beginPath(); ctx.ellipse(0, 6, 38, 4.4, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.strokeStyle = SHEEN; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-21, 6); ctx.lineTo(-19, -14); ctx.quadraticCurveTo(0, -19, 19, -14); ctx.lineTo(21, 6); ctx.quadraticCurveTo(0, 11, -21, 6); ctx.closePath();
    fillStroke(ctx, BLACK, EDGE);
    ctx.beginPath(); ctx.moveTo(-16, -12.5); ctx.quadraticCurveTo(0, -16, 16, -12.5); ctx.strokeStyle = SHEEN; ctx.lineWidth = 1.4; ctx.stroke();
    // band
    ctx.beginPath(); ctx.moveTo(-20.4, 0); ctx.quadraticCurveTo(0, 4.5, 20.4, 0); ctx.lineTo(21, 6); ctx.quadraticCurveTo(0, 11, -21, 6); ctx.closePath();
    ctx.lineWidth = 1.2; fillStroke(ctx, SASH, SASH_EDGE);
    for (const [x, y] of [[-14, 4.4], [-7, 5.4], [0, 5.8], [7, 5.4], [14, 4.4]]) dot(ctx, x, y, 1.6, SILVER, SASH_EDGE, 0.8);
    ctx.restore();
  },
};

/** Black cloth mask around the head with two eye holes, or one for a single eye. The eyes and their expression stay visible. */
export const avengermask: SkinPart = {
  id: 'avengermask', anchor: 'eye-line', swatch: BLACK, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-23.5, -8.5); ctx.quadraticCurveTo(-8, -10, 0, -8); ctx.quadraticCurveTo(10, -10, 23.5, -8);
    ctx.lineTo(23.5, 3); ctx.quadraticCurveTo(14, 9, 4, 6.5); ctx.quadraticCurveTo(0, 3.5, -4, 6.5); ctx.quadraticCurveTo(-18, 9, -23.5, -8.5); ctx.closePath();
    const holes = f.frontEye?.x === 0 ? [[0, 9.5]] : [[-8, 6.6], [8, 6.6]];
    for (const [x, rx] of holes) { ctx.moveTo(x + rx, 0); ctx.ellipse(x, 0, rx, 5.6, 0, 0, Math.PI * 2); }
    ctx.fillStyle = BLACK; ctx.fill('evenodd'); ctx.strokeStyle = EDGE; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  },
};

/** Black cape with a red lining and a red waist sash. Both sit in the body slot, so they are one item. */
export const avengercape: SkinPart = {
  id: 'avengercape', anchor: 'body', swatch: BLACK, swing: STRENGTH,
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineWidth = 1.6;
    const p = swingPath(ctx, f, [0, -8], [0, 32], STRENGTH, 1);
    ctx.beginPath(); p.moveTo(-16, -10); p.quadraticCurveTo(-31, 6, -41, 38);
    p.quadraticCurveTo(-30, 35, -20, 41); p.quadraticCurveTo(0, 35, 20, 41);
    p.quadraticCurveTo(30, 35, 41, 38); p.quadraticCurveTo(31, 6, 16, -10); ctx.closePath(); fillStroke(ctx, BLACK, EDGE);
    // lining along both edges
    for (const s of [-1, 1]) {
      ctx.beginPath(); p.moveTo(s * 19, -4); p.quadraticCurveTo(s * 29, 10, s * 37, 35); p.quadraticCurveTo(s * 31, 33, s * 27, 35);
      p.quadraticCurveTo(s * 26, 12, s * 19, -4); ctx.closePath(); ctx.fillStyle = LINING; ctx.fill();
    }
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // cape over both shoulders and down the sides, open at the front
    const top = edgesAt(f, -9, 23), mid = edgesAt(f, 8, 28), low = edgesAt(f, 25, 31);
    for (const [s, x, x2, x3] of [[-1, top.left, mid.left, low.left], [1, top.right, mid.right, low.right]]) {
      ctx.beginPath(); ctx.moveTo(0, 4); ctx.quadraticCurveTo(x * 0.6, 1, x, -9); ctx.quadraticCurveTo(x2, -1, x2, 8); ctx.quadraticCurveTo(x2 + s * 3, 17, x3, 25);
      ctx.lineTo(x3 - s * 9, 25); ctx.quadraticCurveTo(s * 18, 13, 0, 9); ctx.closePath();
      ctx.lineWidth = 1.5; fillStroke(ctx, BLACK, EDGE);
      ctx.beginPath(); ctx.moveTo(s * 8, 6); ctx.quadraticCurveTo(s * 21, 6, x3 - s * 5, 22); ctx.strokeStyle = SHEEN; ctx.lineWidth = 1.2; ctx.stroke();
    }
    dot(ctx, 0, 7, 3, SILVER, EDGE, 1.2);
    // sash with a knot and two ends at the side
    ctx.fillStyle = SASH; ctx.strokeStyle = SASH_EDGE; ctx.lineWidth = 1.6;
    wrapBand(ctx, f, 22, 31, 32);
    for (const y of [25, 28]) { const e = edgesAt(f, y, 31); line(ctx, e.left + 1.5, y, e.right - 1.5, y, SASH_EDGE, 0.9); }
    ctx.scale(f.facing, 1);
    polygon(ctx, [-13, 28, -8, 41, -13, 39.5, -17, 42, -18, 28], SASH, SASH_EDGE, 1.4);
    polygon(ctx, [-13, 28, -21, 39, -23, 36, -27, 36.5, -18, 26], SASH, SASH_EDGE, 1.4);
    ctx.beginPath(); ctx.ellipse(-15, 27, 4.2, 5, 0, 0, Math.PI * 2); ctx.lineWidth = 1.4; fillStroke(ctx, SASH, SASH_EDGE);
    ctx.restore();
  },
};
