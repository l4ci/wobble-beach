import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';
import { beginHat, fillStroke } from './hat';

const HAT = '#6f4a2b', HAT_EDGE = '#33200f', BAND = '#d9b36c', BAND_EDGE = '#7a5a22';
const COAT = '#b78d58', COAT_EDGE = '#56391a', LINING = '#7d5a33', STAR = '#ffd25a', STAR_EDGE = '#8a6200';

/** Dark brown hat with a tall flat crown, light band and a wide level brim that dips at the front (+x = front). */
export const sheriffhat: SkinPart = {
  id: 'sheriffhat', anchor: 'head-top', swatch: HAT,
  draw(ctx, f) {
    beginHat(ctx, f, true, 2);
    ctx.beginPath(); ctx.moveTo(-19, 5); ctx.lineTo(-17, -20); ctx.quadraticCurveTo(-15, -25, -9, -25); ctx.quadraticCurveTo(1, -22, 11, -25); ctx.quadraticCurveTo(16, -25, 17, -20); ctx.lineTo(19, 4); ctx.quadraticCurveTo(0, 9, -19, 5); ctx.closePath(); fillStroke(ctx, HAT, HAT_EDGE);
    ctx.beginPath(); ctx.moveTo(-12, -20); ctx.quadraticCurveTo(1, -16, 13, -20); ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-18.6, -4); ctx.quadraticCurveTo(0, 0, 18.3, -5); ctx.lineTo(19, 3); ctx.quadraticCurveTo(0, 8, -19, 4); ctx.closePath(); fillStroke(ctx, BAND, BAND_EDGE);
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-42, 4); ctx.quadraticCurveTo(-30, 0, -19, 2); ctx.quadraticCurveTo(0, 6.5, 19, 1); ctx.quadraticCurveTo(32, -1, 43, 6);
    ctx.quadraticCurveTo(38, 11, 24, 9.5); ctx.quadraticCurveTo(0, 13, -22, 10); ctx.quadraticCurveTo(-38, 10, -42, 4); ctx.closePath(); fillStroke(ctx, HAT, HAT_EDGE);
    ctx.restore();
  },
};

/** Swing strength of the two coat tails. */
const TAILS = 0.5;

/** Long open coat with wide lapels, two tails beside the body and a plain five-pointed star on the chest (+x = front). */
export const sheriffcoat: SkinPart = {
  id: 'sheriffcoat', anchor: 'body', swatch: COAT, clipToBody: true, swing: TAILS,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const p = swingPath(ctx, f, [0, 6], [0, 42], TAILS, f.facing);
    for (const s of [-1, 1]) {
      ctx.beginPath(); p.moveTo(s * 24, -2); p.quadraticCurveTo(s * 42, 14, s * 44, 41); p.quadraticCurveTo(s * 32, 46, s * 18, 43); p.lineTo(s * 10, 10); ctx.closePath(); fillStroke(ctx, LINING, COAT_EDGE);
      ctx.beginPath(); p.moveTo(s * 24, -2); p.quadraticCurveTo(s * 42, 14, s * 44, 41); p.lineTo(s * 35, 43); p.lineTo(s * 28, 4); ctx.closePath(); fillStroke(ctx, COAT, COAT_EDGE);
    }
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.5;
    const e = facingEdges(edgesAt(f, 0, 27), f.facing);
    for (const [s, w] of [[-1, e.left], [1, e.right]]) {
      ctx.beginPath(); ctx.moveTo(w + s * 20, -6); ctx.lineTo(s * 12, -4); ctx.quadraticCurveTo(s * 5, 18, s * 13, 48); ctx.lineTo(w + s * 20, 48); ctx.closePath(); fillStroke(ctx, COAT, COAT_EDGE);
      // lapel, pocket and seam
      ctx.beginPath(); ctx.moveTo(s * 12, -4); ctx.lineTo(s * 22, -4); ctx.lineTo(s * 24, 7); ctx.lineTo(s * 17, 8); ctx.lineTo(s * 8.5, 18); ctx.quadraticCurveTo(s * 8, 6, s * 12, -4); ctx.closePath(); fillStroke(ctx, LINING, COAT_EDGE);
      ctx.beginPath(); ctx.moveTo(s * 18, 29); ctx.lineTo(s * 31, 27); ctx.stroke();
    }
    ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 3 : 7; ctx.lineTo(23.5 + Math.cos(a) * r, 16.5 + Math.sin(a) * r); }
    ctx.closePath(); ctx.lineWidth = 1.2; fillStroke(ctx, STAR, STAR_EDGE);
    ctx.restore();
  },
};
