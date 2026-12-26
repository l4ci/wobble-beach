import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { dot, line, polygon } from '../../drawing-primitives';

type Ctx = CanvasRenderingContext2D;
const TWEED = '#c39a63', TWEED_EDGE = '#5a3c1c', TWEED_DARK = '#a27943', TWEED_LIGHT = '#e2c393';
const VEST = '#2f7d6b', VEST_EDGE = '#143d35', POLO = '#fffdf6', POLO_EDGE = '#8a8f9c', ROSE = '#f28a7c', CREAM = '#ffe9b8';

function capCrown(ctx: Ctx): void {
  ctx.beginPath(); ctx.moveTo(-25, 13); ctx.bezierCurveTo(-31, -2, -20, -14, -4, -14);
  ctx.bezierCurveTo(12, -14, 27, -6, 31, 5); ctx.quadraticCurveTo(4, 6, -25, 13); ctx.closePath();
}

/** Flat tweed cap: the low crown leans over a short brim at the front (+x via `facing`). */
export const flatcap: SkinPart = {
  id: 'flatcap', anchor: 'head-top', swatch: TWEED,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // brim below the crown
    ctx.beginPath(); ctx.moveTo(-2, 9); ctx.quadraticCurveTo(24, 1, 37, 8); ctx.quadraticCurveTo(39, 12, 33, 12); ctx.quadraticCurveTo(14, 10, -2, 9);
    ctx.closePath(); fillStroke(ctx, TWEED_DARK, TWEED_EDGE);
    capCrown(ctx); fillStroke(ctx, TWEED, TWEED_EDGE);
    // check
    ctx.save(); capCrown(ctx); ctx.clip();
    for (let k = -3; k <= 4; k++) line(ctx, k * 9 - 5, -16, k * 9 + 1, 14, TWEED_DARK, 1.6);
    for (const y of [-8, 0, 8]) { ctx.beginPath(); ctx.moveTo(-32, y + 3); ctx.quadraticCurveTo(0, y - 5, 34, y + 1); ctx.strokeStyle = TWEED_LIGHT; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.restore();
    capCrown(ctx); ctx.strokeStyle = TWEED_EDGE; ctx.lineWidth = 1.8; ctx.stroke();
    dot(ctx, -3, -14, 2.6, TWEED_DARK, TWEED_EDGE, 1.3);
    ctx.restore();
  },
};

/** Vest outline: V-neck and two armholes; the polo shirt shows around it. */
function vest(ctx: Ctx): void {
  ctx.beginPath(); ctx.moveTo(-17, -1); ctx.lineTo(0, 15); ctx.lineTo(17, -1); ctx.quadraticCurveTo(17, 10, 27, 19);
  ctx.lineTo(41, 24); ctx.lineTo(41, 43); ctx.lineTo(-41, 43); ctx.lineTo(-41, 24); ctx.lineTo(-27, 19); ctx.quadraticCurveTo(-17, 10, -17, -1); ctx.closePath();
}

/** Sleeveless vest with a diamond pattern over a white polo shirt. Both sit in the body slot, so they are one item. */
export const argylevest: SkinPart = {
  id: 'argylevest', anchor: 'body', swatch: VEST, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = POLO; ctx.fillRect(-42, -2, 84, 46);
    ctx.lineWidth = 1.8; vest(ctx); fillStroke(ctx, VEST, VEST_EDGE);
    ctx.save(); vest(ctx); ctx.clip();
    for (let col = -2; col <= 2; col++) {
      const x = col * 14;
      for (const y of [8, 28, 48]) polygon(ctx, [x, y - 10, x + 7, y, x, y + 10, x - 7, y], col % 2 ? CREAM : ROSE);
    }
    // thin crossing lines
    ctx.setLineDash([2, 1.6]);
    for (let col = -5; col <= 5; col++) for (const s of [-1, 1]) line(ctx, col * 14 - s * 17.5, -7, col * 14 + s * 17.5, 43, POLO, 0.9);
    ctx.setLineDash([]);
    ctx.fillStyle = VEST; ctx.fillRect(-42, 38, 84, 8); line(ctx, -42, 38, 42, 38, VEST_EDGE, 1.4);
    ctx.restore();
    // ribbed edges of the V-neck and armholes
    vest(ctx); ctx.strokeStyle = VEST_EDGE; ctx.lineWidth = 1.8; ctx.stroke();
    // polo collar and buttons
    for (const s of [-1, 1]) polygon(ctx, [s * 1.8, 5, s * 14, -4, s * 20, 1, s * 9, 11, s * 2.6, 8], POLO, POLO_EDGE, 1.3);
    dot(ctx, 0, 11, 1, POLO_EDGE);
    ctx.restore();
  },
};
