import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { wrapBand } from '../wrap-band';
import { beginHat, fillStroke } from './hat';
import { beginHelmet, clipOutsideFace, inFaceFrame } from './helmet-face';

const VIOLET = '#6d45b8', EDGE = '#33205e', WHITE = '#ffffff', ORANGE = '#ff9a2e', DARK = '#23232d', LIGHT = '#9a78dc';

type Ctx = CanvasRenderingContext2D;

/** Wide opening in the face frame, from above the brows to below the mouth. */
function opening(ctx: Ctx): void {
  ctx.moveTo(-10, -14); ctx.lineTo(12, -14); ctx.quadraticCurveTo(19, -13, 19, -5); ctx.lineTo(18, 14); ctx.quadraticCurveTo(17, 23, 8, 23.5);
  ctx.lineTo(-8, 23.5); ctx.quadraticCurveTo(-17, 23, -18, 14); ctx.lineTo(-19, -5); ctx.quadraticCurveTo(-19, -14, -10, -14); ctx.closePath();
}
/** Shell with a spoiler at the back and a chin guard that juts out at the front. */
function shell(ctx: Ctx): void {
  ctx.beginPath(); ctx.moveTo(-25, 45); ctx.bezierCurveTo(-31, 38, -34, 26, -35, 14); ctx.lineTo(-41, 9); ctx.lineTo(-34, 3); ctx.bezierCurveTo(-31, -13, -16, -19, 1, -19);
  ctx.bezierCurveTo(25, -19, 35, -2, 34, 20); ctx.lineTo(38, 36); ctx.quadraticCurveTo(38, 45, 28, 47); ctx.quadraticCurveTo(0, 53, -25, 45); ctx.closePath();
}

/** Racing helmet with the visor open: a stripe over the crown, a dark sun strip and a chin guard with air slots (+x = front). */
export const racinghelmet: SkinPart = {
  id: 'racinghelmet', anchor: 'head-top', swatch: VIOLET,
  drawBehind(ctx, f) {
    beginHat(ctx, f, true); shell(ctx); ctx.fillStyle = DARK; ctx.fill(); ctx.restore();
    inFaceFrame(ctx, f, c => { c.fillStyle = DARK; c.beginPath(); opening(c); c.fill(); });
  },
  draw(ctx, f) {
    beginHelmet(ctx, f, opening, 1.8);
    shell(ctx); fillStroke(ctx, VIOLET, EDGE);
    ctx.save(); shell(ctx); ctx.clip();
    // stripe from the back over the crown to the front, orange below it
    ctx.beginPath(); ctx.moveTo(-42, 9); ctx.quadraticCurveTo(-22, -9, 10, -10.5); ctx.lineTo(40, -4); ctx.lineTo(40, -24); ctx.lineTo(-2, -15.5); ctx.quadraticCurveTo(-26, -14, -42, -4); ctx.closePath(); ctx.fillStyle = WHITE; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-42, 34); ctx.lineTo(-14, 27); ctx.lineTo(-8, 56); ctx.lineTo(-42, 56); ctx.closePath(); ctx.fillStyle = ORANGE; ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(-19, 19, 4.4, 0, Math.PI * 2); fillStroke(ctx, WHITE, EDGE);
    shell(ctx); ctx.lineWidth = 1.8; ctx.strokeStyle = EDGE; ctx.stroke();
    ctx.restore();
    ctx.save(); clipOutsideFace(ctx, f, opening);
    inFaceFrame(ctx, f, c => {
      c.lineJoin = 'round'; c.beginPath(); opening(c); c.strokeStyle = DARK; c.lineWidth = 6; c.stroke();
      c.beginPath(); c.moveTo(-20, -13); c.quadraticCurveTo(0, -25, 21, -13.5); c.lineTo(17, -11); c.lineTo(-16, -11); c.closePath(); c.fillStyle = DARK; c.fill();
      c.beginPath(); c.moveTo(3, -17.5); c.lineTo(13, -15.5); c.strokeStyle = '#6fb6d8'; c.lineWidth = 1.8; c.lineCap = 'round'; c.stroke();
      for (const x of [2, 8, 14]) { c.beginPath(); c.moveTo(x, 28); c.lineTo(x + 2, 31.5); c.strokeStyle = EDGE; c.lineWidth = 2; c.stroke(); }
    });
    ctx.restore();
  },
};

/** Racing suit: white shoulders, a chequered stripe across the chest, zip and a belt (+x = front). */
export const racingsuit: SkinPart = {
  id: 'racingsuit', anchor: 'body', swatch: VIOLET, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.4;
    ctx.fillStyle = VIOLET; ctx.fillRect(-42, -2, 84, 46);
    ctx.beginPath(); ctx.moveTo(-42, -4); ctx.quadraticCurveTo(0, 4, 42, -4); ctx.lineTo(42, 9); ctx.quadraticCurveTo(0, 15, -42, 9); ctx.closePath(); fillStroke(ctx, WHITE, EDGE);
    // chequered stripe, two rows
    ctx.fillStyle = WHITE; ctx.fillRect(-42, 14, 84, 11); ctx.fillStyle = DARK;
    for (let i = 0; i < 15; i++) ctx.fillRect(-41 + i * 5.5, 14 + (i % 2) * 5.5, 5.5, 5.5);
    ctx.strokeStyle = EDGE; ctx.beginPath(); ctx.moveTo(-42, 14); ctx.lineTo(42, 14); ctx.moveTo(-42, 25); ctx.lineTo(42, 25); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(4, 14); ctx.moveTo(4, 25); ctx.lineTo(4, 44); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(18, -2); ctx.lineTo(16, 5); ctx.lineTo(-10, 5); ctx.closePath(); fillStroke(ctx, ORANGE, EDGE);
    ctx.fillStyle = ORANGE; ctx.strokeStyle = EDGE; wrapBand(ctx, f, 30, 34.5, 40);
    ctx.beginPath(); ctx.roundRect(0, 29, 9, 6.5, 1.5); fillStroke(ctx, WHITE, EDGE);
    ctx.strokeStyle = LIGHT; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-21, 28); ctx.lineTo(-12, 28); ctx.stroke();
    ctx.restore();
  },
};
