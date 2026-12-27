import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { dot, line } from '../../drawing-primitives';

const METAL = '#aebbd6', METAL_DARK = '#7f8eb5', METAL_LIGHT = '#dfe7f6', INK = '#1d2340', BOLT = '#eef4ff';
const RED = '#ff5a5a', YELLOW = '#ffd23f', GREEN = '#4de08a', CYAN = '#0fb8d6';

/** Riveted metal cap with a bolt over each ear and an antenna with a red ball. */
export const robothead: SkinPart = {
  id: 'robothead', anchor: 'head-top', swatch: METAL,
  draw(ctx, f) {
    beginHat(ctx, f, false, 1.8);
    // antenna: foot, rod with a coil, ball
    line(ctx, 0, -12, 0, -31, INK, 4.4); line(ctx, 0, -12, 0, -31, METAL_LIGHT, 1.8);
    for (const y of [-18, -22]) { ctx.beginPath(); ctx.ellipse(0, y, 4.6, 1.9, 0, 0, Math.PI * 2); ctx.lineWidth = 1.3; fillStroke(ctx, METAL_LIGHT, INK); }
    dot(ctx, 0, -34, 5.6, RED, INK, 1.8); dot(ctx, -1.8, -35.8, 1.5, '#ffffff');
    ctx.beginPath(); ctx.roundRect(-7, -14, 14, 7, 2); ctx.lineWidth = 1.6; fillStroke(ctx, METAL_DARK, INK);
    // ear bolts
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(s * 29 - 4, 2, 8, 13, 2.5); fillStroke(ctx, METAL_DARK, INK);
      line(ctx, s * 33, 8.5, s * 36.5, 8.5, INK, 4.6); line(ctx, s * 33, 8.5, s * 36, 8.5, RED, 2);
    }
    // cap
    ctx.beginPath(); ctx.moveTo(-27, 10); ctx.bezierCurveTo(-28, -4, -20, -10, -11, -10); ctx.lineTo(11, -10); ctx.bezierCurveTo(20, -10, 28, -4, 27, 10);
    ctx.quadraticCurveTo(0, 3, -27, 10); ctx.closePath(); ctx.lineWidth = 1.8; fillStroke(ctx, METAL, INK);
    ctx.beginPath(); ctx.moveTo(-21, -1); ctx.quadraticCurveTo(-18, -6.5, -10, -6.8); ctx.strokeStyle = METAL_LIGHT; ctx.lineWidth = 2.4; ctx.stroke();
    // brow band with rivets
    ctx.beginPath(); ctx.moveTo(-28, 11); ctx.lineTo(-27.5, 3.5); ctx.quadraticCurveTo(0, -3.5, 27.5, 3.5); ctx.lineTo(28, 11); ctx.quadraticCurveTo(0, 4, -28, 11); ctx.closePath();
    ctx.lineWidth = 1.5; fillStroke(ctx, METAL_DARK, INK);
    for (const [x, y] of [[-21, 5.4], [-10.5, 3.6], [0, 3], [10.5, 3.6], [21, 5.4]]) dot(ctx, x, y, 1.6, BOLT, INK, 0.8);
    ctx.restore();
  },
};

/** Metal body: a neck ring, a chest panel with three buttons and a gauge, a belt seam and rivets. Symmetric. */
export const robotbody: SkinPart = {
  id: 'robotbody', anchor: 'body', swatch: METAL, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = METAL; ctx.fillRect(-42, -2, 84, 46);
    ctx.fillStyle = METAL_DARK; ctx.fillRect(-42, 29, 84, 15);
    line(ctx, -42, 29, 42, 29, INK, 1.8); line(ctx, 0, 29, 0, 44, INK, 1.4);
    // neck ring
    ctx.beginPath(); ctx.moveTo(-42, -4); ctx.lineTo(-42, 0); ctx.quadraticCurveTo(0, 7, 42, 0); ctx.lineTo(42, -4); ctx.closePath(); ctx.lineWidth = 1.5; fillStroke(ctx, METAL_LIGHT, INK);
    // light edge of the plate
    ctx.beginPath(); ctx.moveTo(-26, 9); ctx.quadraticCurveTo(-29, 17, -28, 25); ctx.strokeStyle = METAL_LIGHT; ctx.lineWidth = 2.6; ctx.stroke();
    // chest panel: gauge above, buttons below
    ctx.beginPath(); ctx.roundRect(-16, 7, 32, 18, 3); ctx.lineWidth = 1.6; fillStroke(ctx, INK, INK);
    ctx.beginPath(); ctx.roundRect(-12.5, 9.6, 25, 5, 1.5); ctx.fillStyle = CYAN; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-10, 12.2); ctx.lineTo(-4, 12.2); ctx.lineTo(-2, 10.8); ctx.lineTo(1, 13.6); ctx.lineTo(3, 12.2); ctx.lineTo(10, 12.2); ctx.strokeStyle = '#eafcff'; ctx.lineWidth = 1; ctx.stroke();
    [RED, YELLOW, GREEN].forEach((c, k) => dot(ctx, -8.5 + k * 8.5, 19.6, 2.9, c, METAL_LIGHT, 0.9));
    for (const s of [-1, 1]) for (const [x, y] of [[21, 10], [22.5, 24], [13, 35], [24, 34]]) dot(ctx, s * x, y, 1.9, BOLT, INK, 1);
    ctx.restore();
  },
};
