import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { dot, line } from '../../drawing-primitives';

const PETAL = '#f2456f', DARK = '#c92a56', LIGHT = '#ff8aa6', EDGE = '#7a0f2e', STEM = '#58b947', STEM_EDGE = '#1f6a2c';
/** A tulip upside down on the head: the open blossom is the hat, the stem with one leaf stands up. */
export const tuliphat: SkinPart = {
  id: 'tuliphat', anchor: 'head-top', swatch: PETAL,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // leaf, then stem
    ctx.beginPath(); ctx.moveTo(1, -22); ctx.bezierCurveTo(6, -36, 18, -40, 27, -36); ctx.bezierCurveTo(24, -27, 14, -21, 3, -20); ctx.closePath(); fillStroke(ctx, STEM, STEM_EDGE);
    line(ctx, 5, -23, 20, -33, STEM_EDGE, 1.1);
    ctx.beginPath(); ctx.moveTo(0, -20); ctx.quadraticCurveTo(-1, -31, -7, -38); ctx.strokeStyle = STEM_EDGE; ctx.lineWidth = 6.4; ctx.stroke(); ctx.strokeStyle = STEM; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.lineWidth = 1.8;
    // back petals show between the front ones
    ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(-13, 13); ctx.lineTo(0, 4); ctx.lineTo(13, 13); ctx.lineTo(24, 0); ctx.closePath(); fillStroke(ctx, DARK, EDGE);
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, -23); ctx.bezierCurveTo(s * 20, -25, s * 31, -10, s * 27, 14); ctx.quadraticCurveTo(s * 13, 8, s * 6, -4); ctx.closePath(); fillStroke(ctx, PETAL, EDGE); }
    ctx.beginPath(); ctx.moveTo(0, -23); ctx.bezierCurveTo(-13, -17, -15, 0, 0, 12); ctx.bezierCurveTo(15, 0, 13, -17, 0, -23); ctx.closePath(); fillStroke(ctx, LIGHT, EDGE);
    line(ctx, 0, -14, 0, 4, '#ffc2d0', 2);
    ctx.restore();
  },
};

const WING = '#ffd84a', WING_EDGE = '#6b3d00', SPOT = '#ff8a2b';
/** Butterfly wings behind the body, held by two thin straps. Symmetric. */
export const butterflywings: SkinPart = {
  id: 'butterflywings', anchor: 'body', swatch: WING,
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = ctx.lineCap = 'round'; ctx.lineWidth = 1.8;
    for (const s of [-1, 1]) {
      ctx.save(); ctx.scale(s, 1);
      ctx.beginPath(); ctx.moveTo(14, 12); ctx.bezierCurveTo(30, 8, 44, 14, 41, 27); ctx.bezierCurveTo(39, 38, 25, 37, 15, 22); ctx.closePath(); fillStroke(ctx, '#ffb52e', WING_EDGE);
      ctx.beginPath(); ctx.moveTo(12, 10); ctx.bezierCurveTo(16, -8, 30, -18, 39, -15); ctx.bezierCurveTo(45, -8, 41, 9, 32, 13); ctx.quadraticCurveTo(22, 16, 12, 12); ctx.closePath(); fillStroke(ctx, WING, WING_EDGE);
      dot(ctx, 34.5, -6.5, 3.8, SPOT, WING_EDGE, 1.2); dot(ctx, 34.5, -6.5, 1.3, '#ffffff');
      dot(ctx, 34.5, 25.5, 3, '#fff3b0', WING_EDGE, 1.1);
      line(ctx, 26, 6, 32, 2, WING_EDGE, 1.1); line(ctx, 25, 18, 30, 21, WING_EDGE, 1.1);
      ctx.restore();
    }
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineCap = 'round';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 18, -4); ctx.quadraticCurveTo(s * 15, 6, s * 24, 13); ctx.strokeStyle = WING_EDGE; ctx.lineWidth = 3.6; ctx.stroke(); ctx.strokeStyle = SPOT; ctx.lineWidth = 1.7; ctx.stroke(); }
    ctx.restore();
  },
};

const FLUFF = '#ffffff', FLUFF_DIM = '#a9c6d4', FLUFF_BACK = '#dcebf2', FLUFF_EDGE = '#4f7082';
/** A dandelion clock in the mouth corner: a round white seed head on a bent stem (+x = front). */
export const dandelion: SkinPart = {
  id: 'dandelion', anchor: 'mouth', swatch: FLUFF, mouth: 'closed',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale); ctx.lineCap = ctx.lineJoin = 'round';
    for (const [c, w] of [['#2f6b2a', 3.2], ['#7cc458', 1.6]] as const) { ctx.beginPath(); ctx.moveTo(-3, 4.4); ctx.bezierCurveTo(-1, 11, 6, 14.5, 9.6, 6); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.stroke(); }
    // Fine tufts stand out all round; inside, white dots in a spiral on a pale ball. No heart and no petals: it must not look like a daisy.
    const X = 10, Y = 1.4, R = 5.4;
    for (const [c, w] of [[FLUFF_EDGE, 1.7], [FLUFF, 0.7]] as const) for (let i = 0; i < 22; i++) { const a = i * Math.PI / 11; line(ctx, X, Y, X + Math.cos(a) * 7, Y + Math.sin(a) * 7, c, w); }
    dot(ctx, X, Y, R, FLUFF_BACK, FLUFF_DIM, 0.8);
    for (let i = 0; i < 26; i++) { const r = Math.sqrt((i + 0.5) / 26) * R * 0.95, a = i * 2.39996; dot(ctx, X + Math.cos(a) * r, Y + Math.sin(a) * r, 0.85, i % 4 ? FLUFF : FLUFF_DIM); }
    ctx.restore();
  },
};
