import { applyBodyTransform, beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';
import { beginHat, fillStroke } from './hat';

const SKY = '#8fc4f2', CREAM = '#fffaf0', EDGE = '#3c5f8a', MASK = '#7d6bc9', MASK_EDGE = '#3b2f78', LASH = '#f3efff', MOON = '#ffd45c', MOON_EDGE = '#8a6200';

/** Swing strength of the long tip. */
const TIP = 0.9;

/** Long striped nightcap that falls to the back, with a light rim and a pompom (+x = front). */
export const nightcap: SkinPart = {
  id: 'nightcap', anchor: 'head-top', swatch: SKY, swing: TIP,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.6);
    const p = swingPath(ctx, f, [-24, -20], [-37, -2], TIP, f.facing);
    const cap = (): void => { ctx.beginPath(); ctx.moveTo(23, 3); ctx.bezierCurveTo(22, -20, 4, -34, -14, -30); p.bezierCurveTo(-32, -27, -41, -12, -41, 8); p.lineTo(-34, 9); p.quadraticCurveTo(-32, -6, -23, -8); ctx.lineTo(-24, 5); ctx.closePath(); };
    cap(); fillStroke(ctx, SKY, EDGE);
    ctx.save(); cap(); ctx.clip(); ctx.strokeStyle = CREAM; ctx.lineWidth = 4.5; ctx.beginPath();
    ctx.moveTo(14, -26); ctx.quadraticCurveTo(8, -10, 14, 6); ctx.moveTo(1, -34); ctx.quadraticCurveTo(-6, -14, 0, 6); ctx.moveTo(-12, -36); ctx.quadraticCurveTo(-18, -16, -13, 6);
    p.moveTo(-23, -34); p.lineTo(-24, -6); p.moveTo(-42, -16); p.lineTo(-28, -8); p.moveTo(-44, -1); p.lineTo(-30, 2); ctx.stroke(); ctx.restore();
    cap(); ctx.strokeStyle = EDGE; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-25, 1); ctx.quadraticCurveTo(0, -5, 25, 0); ctx.quadraticCurveTo(28, 4, 25, 7.5); ctx.quadraticCurveTo(0, 2, -25, 8.5); ctx.quadraticCurveTo(-29, 5, -25, 1); ctx.closePath(); fillStroke(ctx, CREAM, EDGE);
    p.rigid(-38, 12, () => { ctx.beginPath(); ctx.arc(-38, 12, 5.8, 0, Math.PI * 2); fillStroke(ctx, CREAM, EDGE); });
    ctx.restore();
  },
};

/** Padded sleep mask with two closed eyes, pulled down round the neck, so the face stays free (+x = front). */
export const sleepmask: SkinPart = {
  id: 'sleepmask', anchor: 'neck', swatch: MASK,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1); ctx.translate(0, 6); ctx.lineJoin = ctx.lineCap = 'round';
    const e = edgesAt(f, 5, 27), half = (e.right - e.left) / 2;
    ctx.beginPath(); ctx.moveTo(-half, -1); ctx.quadraticCurveTo(0, 8, half, -1); ctx.strokeStyle = MASK_EDGE; ctx.lineWidth = 4.4; ctx.stroke(); ctx.strokeStyle = MASK; ctx.lineWidth = 2; ctx.stroke();
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-15, 2); ctx.quadraticCurveTo(3, -3, 21, 2); ctx.quadraticCurveTo(24, 14, 13, 14.5); ctx.quadraticCurveTo(6, 14, 3, 9.5); ctx.quadraticCurveTo(0, 14, -7, 14.5); ctx.quadraticCurveTo(-18, 14, -15, 2); ctx.closePath(); fillStroke(ctx, MASK, MASK_EDGE);
    ctx.strokeStyle = LASH; ctx.lineWidth = 1.5; ctx.beginPath();
    for (const x of [-7, 13]) { ctx.moveTo(x - 4.5, 5.5); ctx.quadraticCurveTo(x, 10, x + 4.5, 5.5); ctx.moveTo(x, 8); ctx.lineTo(x, 11); ctx.moveTo(x - 3, 7.2); ctx.lineTo(x - 4.4, 9.6); ctx.moveTo(x + 3, 7.2); ctx.lineTo(x + 4.4, 9.6); }
    ctx.stroke(); ctx.restore();
  },
};

/** Striped pyjamas with a round collar, buttons and a moon on the pocket (+x = front). */
export const pyjamas: SkinPart = {
  id: 'pyjamas', anchor: 'body', swatch: SKY, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.4;
    ctx.fillStyle = SKY; ctx.fillRect(-41, -3, 82, 47); ctx.fillStyle = CREAM; for (let x = -37; x < 40; x += 10) ctx.fillRect(x, -3, 5, 47);
    ctx.strokeStyle = EDGE; ctx.beginPath(); ctx.moveTo(-41, -3); ctx.lineTo(41, -3); ctx.moveTo(4, 4); ctx.lineTo(4, 44); ctx.moveTo(-41, 33); ctx.quadraticCurveTo(0, 37, 41, 33); ctx.stroke();
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(4, 1); ctx.quadraticCurveTo(4 + s * 9, -4, 4 + s * 20, -4); ctx.quadraticCurveTo(4 + s * 19, 9, 4 + s * 7, 10); ctx.closePath(); fillStroke(ctx, CREAM, EDGE); }
    ctx.lineWidth = 1.1; for (const y of [15, 24]) { ctx.beginPath(); ctx.arc(7.5, y, 1.9, 0, Math.PI * 2); fillStroke(ctx, MOON, MOON_EDGE); }
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.roundRect(-23, 13, 15, 14, 2.5); fillStroke(ctx, CREAM, EDGE);
    ctx.lineWidth = 1.1; ctx.beginPath(); ctx.arc(-15.5, 20, 4.6, 0.7, Math.PI * 2 - 0.7); ctx.quadraticCurveTo(-17, 20, -12, 23); ctx.closePath(); fillStroke(ctx, MOON, MOON_EDGE);
    ctx.restore();
  },
};
