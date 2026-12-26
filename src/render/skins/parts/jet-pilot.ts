import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { beginHelmet, clipOutsideFace, inFaceFrame } from './helmet-face';
import { dot, line, polygon } from '../../drawing-primitives';

const SHELL = '#d9dee3', EDGE = '#3d4650', INSIDE = '#262c33', VISOR = '#1d2430', GLINT = '#6f8fb0', ORANGE = '#ff8a2a';
const RUBBER = '#4a525c', RUBBER_EDGE = '#1c2127', HOSE = '#7b8590';
const OLIVE = '#737b43', OLIVE_EDGE = '#3a4020', OLIVE_DARK = '#5a6233', ZIP = '#d8d3b0';

type Ctx = CanvasRenderingContext2D;

/** Edge of the face opening in the face frame, open at the chin where the oxygen mask sits. */
function rim(ctx: Ctx): void {
  ctx.moveTo(-14, 25); ctx.quadraticCurveTo(-18, 19, -18, 10); ctx.lineTo(-18, -5); ctx.quadraticCurveTo(-18, -13, -9, -13);
  ctx.lineTo(8, -13); ctx.quadraticCurveTo(16.5, -13, 16.5, -5); ctx.lineTo(16.5, 10); ctx.quadraticCurveTo(16.5, 19, 11, 25);
}
function opening(ctx: Ctx): void { rim(ctx); ctx.lineTo(11, 60); ctx.lineTo(-14, 60); ctx.closePath(); }

/** Smooth shell from the crown to the nape. */
function shell(ctx: Ctx): void {
  ctx.beginPath(); ctx.moveTo(-25, 43); ctx.bezierCurveTo(-37, 34, -36, -2, -25, -14); ctx.bezierCurveTo(-13, -25, 14, -25, 25, -13);
  ctx.bezierCurveTo(29, -9, 30, 2, 29, 12); ctx.lineTo(4, 14); ctx.lineTo(0, 43); ctx.quadraticCurveTo(-13, 45, -25, 43); ctx.closePath();
}

/** Jet helmet with the dark visor pushed up over the brow; the face stays free (front = +x via `facing`). */
export const jethelmet: SkinPart = {
  id: 'jethelmet', anchor: 'head-top', swatch: SHELL,
  drawBehind(ctx, f) {
    beginHat(ctx, f, true);
    ctx.fillStyle = INSIDE; shell(ctx); ctx.fill();
    ctx.restore();
    inFaceFrame(ctx, f, c => { c.fillStyle = INSIDE; c.beginPath(); rim(c); c.closePath(); c.fill(); });
  },
  draw(ctx, f) {
    // front cheek plate: in the face frame, so it stays beside the face when the head is stretched
    ctx.save();
    clipOutsideFace(ctx, f, opening);
    inFaceFrame(ctx, f, c => {
      c.lineJoin = 'round'; c.lineWidth = 1.8;
      c.beginPath(); c.moveTo(13, -13); c.lineTo(22, -9); c.quadraticCurveTo(26, 6, 23, 18); c.quadraticCurveTo(20, 27, 11, 28); c.lineTo(8, 10);
      c.closePath(); fillStroke(c, SHELL, EDGE);
    });
    ctx.restore();
    beginHelmet(ctx, f, opening, 1.8);
    shell(ctx); fillStroke(ctx, SHELL, EDGE);
    // orange stripes over the crown to the nape
    ctx.lineCap = 'butt'; ctx.strokeStyle = ORANGE; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(-13, -19); ctx.quadraticCurveTo(-27, -8, -28, 8); ctx.stroke();
    ctx.lineCap = 'round';
    // ear cup
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(-19, 22, 7.5, 9.5, 0, 0, Math.PI * 2); fillStroke(ctx, '#b4bcc5', EDGE);
    ctx.beginPath(); ctx.ellipse(-19, 22, 3.6, 5, 0, 0, Math.PI * 2); fillStroke(ctx, SHELL, EDGE);
    // raised visor on its housing
    ctx.beginPath(); ctx.moveTo(-14, 8); ctx.quadraticCurveTo(-16, -8, -5, -15); ctx.quadraticCurveTo(14, -23, 28, -11);
    ctx.quadraticCurveTo(34, -4, 33, 6); ctx.quadraticCurveTo(10, -3, -14, 8); ctx.closePath(); fillStroke(ctx, VISOR, EDGE);
    ctx.strokeStyle = GLINT; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-6, -7); ctx.quadraticCurveTo(4, -14, 15, -13); ctx.stroke();
    ctx.lineWidth = 1.6; dot(ctx, -13, 7, 3, ORANGE, EDGE);
    ctx.restore();
    ctx.save();
    clipOutsideFace(ctx, f, opening);
    inFaceFrame(ctx, f, c => { c.beginPath(); rim(c); c.strokeStyle = EDGE; c.lineWidth = 4; c.lineJoin = 'round'; c.stroke(); });
    ctx.restore();
  },
};

/** Oxygen mask over the mouth with two straps and a ribbed hose; it replaces the expression mouth. */
export const oxygenmask: SkinPart = {
  id: 'oxygenmask', anchor: 'mouth', swatch: RUBBER, mouth: 'hidden',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of [-1, 1]) line(ctx, s * 8, 1, s * 16.5, -2, RUBBER_EDGE, 3);
    // hose to the rear, below the mask
    ctx.beginPath(); ctx.moveTo(1, 9); ctx.quadraticCurveTo(-4, 12.2, -14, 11); ctx.strokeStyle = RUBBER_EDGE; ctx.lineWidth = 4.8; ctx.stroke();
    ctx.lineCap = 'butt'; ctx.strokeStyle = HOSE; ctx.lineWidth = 2.8; ctx.setLineDash([1.8, 1]); ctx.stroke(); ctx.setLineDash([]);
    // cup
    ctx.beginPath(); ctx.moveTo(-7, -4); ctx.quadraticCurveTo(1, -8, 9, -4); ctx.quadraticCurveTo(13, 3, 8, 9);
    ctx.quadraticCurveTo(1, 13, -6, 9); ctx.quadraticCurveTo(-11, 3, -7, -4); ctx.closePath();
    ctx.lineWidth = 1.6; fillStroke(ctx, RUBBER, RUBBER_EDGE);
    dot(ctx, 2, 3, 4, HOSE, RUBBER_EDGE, 1.3); line(ctx, -0.4, 3, 4.4, 3, RUBBER_EDGE, 1.3);
    ctx.restore();
  },
};

/** Olive flight suit with a zip, pockets and three invented patches: a wave, a sun and a ball. */
export const flightsuit: SkinPart = {
  id: 'flightsuit', anchor: 'body', swatch: OLIVE, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = OLIVE; ctx.fillRect(-42, -2, 84, 46);
    // collar
    for (const s of [-1, 1]) polygon(ctx, [s * 2, 5, s * 21, -3, s * 21, 3, s * 9, 9], OLIVE_DARK, OLIVE_EDGE, 1.3);
    // zip and waist seam
    line(ctx, 0, 6, 0, 42, OLIVE_EDGE, 3); ctx.setLineDash([1.4, 2.2]); line(ctx, 0, 7, 0, 41, ZIP, 1.4); ctx.setLineDash([]);
    line(ctx, -36, 27, 36, 27, OLIVE_EDGE, 1.5);
    // slanted pockets
    for (const s of [-1, 1]) line(ctx, s * 8, 35, s * 20, 31, OLIVE_EDGE, 1.8);
    // patches: sun on the front chest, wave at the back, ball on the sleeve
    ctx.beginPath(); ctx.roundRect(6.5, 10, 13, 12, 2); fillStroke(ctx, '#7b4fc4', OLIVE_EDGE);
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; line(ctx, 13 + Math.cos(a) * 3.2, 16 + Math.sin(a) * 3.2, 13 + Math.cos(a) * 4.8, 16 + Math.sin(a) * 4.8, '#ffd23f', 1.2); }
    dot(ctx, 13, 16, 2.4, '#ffd23f');
    ctx.beginPath(); ctx.roundRect(-19, 11, 13, 9, 2); fillStroke(ctx, '#fffbe7', OLIVE_EDGE);
    ctx.beginPath(); ctx.moveTo(-17, 17); ctx.quadraticCurveTo(-14.5, 12, -12.5, 16); ctx.quadraticCurveTo(-10.5, 19, -8, 14.5);
    ctx.strokeStyle = '#1fa3b8'; ctx.lineWidth = 2; ctx.stroke();
    dot(ctx, 26, 12, 4.4, ORANGE, OLIVE_EDGE, 1.3); ctx.beginPath(); ctx.arc(29, 9, 4.2, 1.4, 3.2); ctx.strokeStyle = '#fffbe7'; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.restore();
  },
};
