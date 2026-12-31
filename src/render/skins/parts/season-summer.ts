import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { dot, line } from '../../drawing-primitives';

const RED = '#ff4d4d', WHITE = '#fff8ee', EDGE = '#7a1420', POLE = '#c98a4a', POLE_EDGE = '#5b3413';
/** A small beach umbrella that stands on the head, on a ring of sand. Symmetric but for the light. */
export const parasolhat: SkinPart = {
  id: 'parasolhat', anchor: 'head-top', swatch: RED,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    line(ctx, 0, -20, 0, 2, POLE_EDGE, 5.4); line(ctx, 0, -20, 0, 2, POLE, 2.6);
    // little sand hill on the crown
    ctx.beginPath(); ctx.moveTo(-17, 4); ctx.quadraticCurveTo(-9, -7, 0, -6); ctx.quadraticCurveTo(9, -7, 17, 4); ctx.quadraticCurveTo(0, 9, -17, 4); ctx.closePath(); fillStroke(ctx, '#ffdf94', '#a8691c');
    // canopy: five fields with a scalloped edge
    const xs = [-45, -28, -10, 10, 28, 45], ys = [-11, -14, -15.5, -15.5, -14, -11];
    for (let i = 0; i < 5; i++) {
      const a = xs[i]!, b = xs[i + 1]!, ya = ys[i]!, yb = ys[i + 1]!;
      ctx.beginPath(); ctx.moveTo(0, -39); ctx.quadraticCurveTo(a * 0.82, -36, a, ya); ctx.quadraticCurveTo((a + b) / 2, Math.max(ya, yb) + 5.5, b, yb); ctx.quadraticCurveTo(b * 0.82, -36, 0, -39); ctx.closePath();
      fillStroke(ctx, i % 2 ? WHITE : RED, EDGE);
    }
    dot(ctx, 0, -39, 2.4, '#ffd23f', POLE_EDGE, 1.2);
    ctx.restore();
  },
};

/** Round holiday glasses: pink and orange evening mirror lenses with a palm in each, white frame. */
export const mirrorshades: SkinPart = {
  id: 'mirrorshades', anchor: 'eye-line', swatch: '#ff8a3d',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale); ctx.lineCap = ctx.lineJoin = 'round';
    line(ctx, -15.4, -3.4, -21, -5.4, '#1d2340', 3); line(ctx, -15.4, -3.4, -21, -5.4, WHITE, 1.4);
    line(ctx, -1.6, -3, 1.6, -3, '#1d2340', 2.8);
    for (const x of [-8.4, 8.4]) {
      dot(ctx, x, -1.4, 8, '#1d2340'); dot(ctx, x, -1.4, 7, WHITE); dot(ctx, x, -1.4, 5.6, '#ffc83d');
      ctx.save(); ctx.beginPath(); ctx.arc(x, -1.4, 5.6, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#ff5f9e'; ctx.fillRect(x - 6, -8, 12, 5); ctx.fillStyle = '#ff8a3d'; ctx.fillRect(x - 6, -3.6, 12, 3);
      ctx.fillStyle = '#4b1c56'; ctx.beginPath(); ctx.ellipse(x, 5, 6, 2.6, 0, 0, Math.PI * 2); ctx.fill();
      line(ctx, x + 1, 3, x + 0.4, -2.4, '#4b1c56', 1.1);
      for (const [dx, dy] of [[-3.6, 0.6], [3.4, 0.6], [-2.6, -2.2], [2.8, -2.2]]) line(ctx, x + 0.4, -2.4, x + 0.4 + dx!, -2.4 + dy!, '#4b1c56', 1.2);
      ctx.restore();
      line(ctx, x - 3.4, -5.2, x - 1.4, -6, '#ffffff', 1.1);
    }
    ctx.restore();
  },
};

const FLESH = '#ff4f5e', RIND = '#2f9e44', RIND_DARK = '#14602a', PALE = '#eaffcf';
/** Swimming trunks like a slice of melon: striped rind as the waistband, red flesh with seeds. */
export const melontrunks: SkinPart = {
  id: 'melontrunks', anchor: 'body', swatch: FLESH, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-42, 15); ctx.quadraticCurveTo(0, 21, 42, 15); ctx.lineTo(42, 44); ctx.lineTo(4, 44); ctx.quadraticCurveTo(0, 34, -4, 44); ctx.lineTo(-42, 44); ctx.closePath(); ctx.lineWidth = 1.6; fillStroke(ctx, FLESH, '#8f1426');
    ctx.beginPath(); ctx.moveTo(-42, 15); ctx.quadraticCurveTo(0, 21, 42, 15); ctx.lineTo(42, 21.4); ctx.quadraticCurveTo(0, 27.4, -42, 21.4); ctx.closePath(); fillStroke(ctx, PALE, PALE);
    ctx.beginPath(); ctx.moveTo(-42, 13.6); ctx.quadraticCurveTo(0, 19.6, 42, 13.6); ctx.lineTo(42, 18.6); ctx.quadraticCurveTo(0, 24.6, -42, 18.6); ctx.closePath(); fillStroke(ctx, RIND, RIND_DARK);
    for (let x = -34; x <= 34; x += 8.5) line(ctx, x, 15.6 + (1 - (x / 42) ** 2) * 3, x + 1.6, 18.6 + (1 - (x / 42) ** 2) * 3, RIND_DARK, 2.6);
    ctx.fillStyle = '#2a1018';
    for (const [x, y] of [[-26, 27], [-16, 31], [-21, 37], [-7, 30], [-10, 37.5], [7, 30], [16, 31], [26, 27], [10, 37.5], [21, 37]]) { ctx.beginPath(); ctx.ellipse(x!, y!, 1.35, 2.1, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
