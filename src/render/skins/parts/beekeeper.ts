import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { wrapBand } from '../wrap-band';
import { beginHat, fillStroke } from './hat';
import { beginHelmet, clipOutsideFace, inFaceFrame } from './helmet-face';

const STRAW = '#f3dfa6', STRAW_EDGE = '#8a6a2c', BAND = '#7a5130', VEIL = '#e8eee9', VEIL_EDGE = '#6f7f78', MESH = '#a9b8b1';
const CLOTH = '#fdfcf6', EDGE = '#6d7480', FOLD = '#d3d8de', HONEY = '#ffbf3a', HONEY_EDGE = '#9a6200';

type Ctx = CanvasRenderingContext2D;

/** Window of the veil in the face frame, from above the brows to below the mouth. */
function opening(ctx: Ctx): void { ctx.moveTo(20, 3); ctx.bezierCurveTo(20, 15, 13, 22, 0, 22); ctx.bezierCurveTo(-13, 22, -20, 15, -20, 3); ctx.bezierCurveTo(-20, -12, -15, -15.5, 0, -15.5); ctx.bezierCurveTo(15, -15.5, 20, -12, 20, 3); ctx.closePath(); }
const veil = (ctx: Ctx): void => { ctx.beginPath(); ctx.moveTo(-27, 2); ctx.quadraticCurveTo(-37, 22, -31, 40); ctx.quadraticCurveTo(0, 51, 32, 40); ctx.quadraticCurveTo(38, 22, 28, 2); ctx.closePath(); };

/** Wide straw hat with a net veil to the shoulders. Its round window is open, so the face stays free (+x = front). */
export const beekeeperhat: SkinPart = {
  id: 'beekeeperhat', anchor: 'head-top', swatch: STRAW,
  drawBehind(ctx, f) { beginHat(ctx, f, true); veil(ctx); ctx.fillStyle = MESH; ctx.fill(); ctx.restore(); },
  draw(ctx, f) {
    beginHelmet(ctx, f, opening, 1.6);
    veil(ctx); ctx.fillStyle = VEIL; ctx.fill();
    ctx.save(); veil(ctx); ctx.clip(); ctx.strokeStyle = MESH; ctx.lineWidth = 0.9; ctx.beginPath();
    for (let i = -14; i < 15; i++) { ctx.moveTo(i * 6, 0); ctx.lineTo(i * 6 + 50, 50); ctx.moveTo(i * 6, 0); ctx.lineTo(i * 6 - 50, 50); }
    ctx.stroke(); ctx.restore();
    veil(ctx); ctx.strokeStyle = VEIL_EDGE; ctx.stroke(); ctx.restore();
    ctx.save(); clipOutsideFace(ctx, f, opening);
    inFaceFrame(ctx, f, c => { c.beginPath(); opening(c); c.strokeStyle = VEIL_EDGE; c.lineWidth = 5.4; c.stroke(); c.strokeStyle = CLOTH; c.lineWidth = 3; c.stroke(); });
    ctx.restore();
    beginHelmet(ctx, f, opening, 1.8);
    ctx.beginPath(); ctx.moveTo(-19, 2); ctx.bezierCurveTo(-20, -24, 20, -24, 20, 1); ctx.closePath(); fillStroke(ctx, STRAW, STRAW_EDGE);
    ctx.beginPath(); ctx.moveTo(-19.5, -4); ctx.quadraticCurveTo(0, 0, 20, -5); ctx.lineTo(20, 2); ctx.lineTo(-19, 3); ctx.closePath(); fillStroke(ctx, BAND, STRAW_EDGE);
    ctx.beginPath(); ctx.ellipse(1, 3, 42, 5.4, -0.02, 0, Math.PI * 2); fillStroke(ctx, STRAW, STRAW_EDGE);
    ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(-32, 3); ctx.quadraticCurveTo(0, 7, 34, 2.5); ctx.moveTo(-9, -14); ctx.quadraticCurveTo(1, -17, 11, -14); ctx.stroke();
    ctx.restore();
  },
};

/** White protective suit with a zip, a gathered waist, two pockets and a honeycomb patch (+x = front). */
export const beekeepersuit: SkinPart = {
  id: 'beekeepersuit', anchor: 'body', swatch: CLOTH, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.4;
    ctx.fillStyle = CLOTH; ctx.fillRect(-41, -3, 82, 47);
    ctx.beginPath(); ctx.moveTo(-41, -5); ctx.quadraticCurveTo(0, 5, 41, -5); ctx.lineTo(41, 1); ctx.quadraticCurveTo(0, 11, -41, 1); ctx.closePath(); fillStroke(ctx, HONEY, HONEY_EDGE);
    ctx.strokeStyle = EDGE; ctx.beginPath(); ctx.moveTo(4, 6); ctx.lineTo(4, 44); ctx.stroke();
    ctx.strokeStyle = FOLD; ctx.lineWidth = 1.6; ctx.beginPath(); for (const x of [-24, -16, -8, 12, 20, 28]) { ctx.moveTo(x, 21); ctx.lineTo(x, 34); } ctx.stroke();
    ctx.lineWidth = 1.4; ctx.fillStyle = HONEY; ctx.strokeStyle = HONEY_EDGE; wrapBand(ctx, f, 25.5, 29, 40);
    for (const x of [-23, 11]) { ctx.beginPath(); ctx.moveTo(x, 34); ctx.lineTo(x + 13, 34); ctx.lineTo(x + 12, 43); ctx.lineTo(x + 1, 43); ctx.closePath(); fillStroke(ctx, CLOTH, EDGE); }
    // three cells of a honeycomb
    ctx.lineWidth = 1.2;
    for (const [x, y] of [[-18, 13], [-10.7, 13], [-14.3, 19.2]]) { ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; ctx.lineTo(x + Math.cos(a) * 4.2, y + Math.sin(a) * 4.2); } ctx.closePath(); fillStroke(ctx, HONEY, HONEY_EDGE); }
    ctx.restore();
  },
};
