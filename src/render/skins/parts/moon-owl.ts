import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { PartFrame, SkinPart } from '../types';
import { edgesAt } from '../wrap-band';
import { fillStroke } from './hat';
import { beginHelmet, clipOutsideFace, eyeOpening, inFaceFrame, maskInside, maskOpening, mouthEdge } from './helmet-face';

const PLUM = '#6b5aa8', DARK = '#3a2f6e', MID = '#4b3d86', EDGE = '#241b4a', LIGHT = '#9184cc', GOLD = '#ffd25a', GOLD_EDGE = '#8a6200', BEAK = '#ff9d2e';

type Ctx = CanvasRenderingContext2D;

const hood = (ctx: Ctx): void => {
  ctx.beginPath(); ctx.moveTo(-26, 30); ctx.quadraticCurveTo(-33, 8, -29, -15); ctx.quadraticCurveTo(-19, -5, -2, -6); ctx.quadraticCurveTo(15, -6, 27, -15);
  ctx.quadraticCurveTo(33, 8, 29, 28); ctx.quadraticCurveTo(22, 35, 9, 31); ctx.quadraticCurveTo(-10, 39, -26, 30); ctx.closePath();
};

/** Owl hood down to the cheeks: two feather tufts, large round eye discs and a small beak. Eyes and mouth stay free (+x = front). */
export const owlmask: SkinPart = {
  id: 'owlmask', anchor: 'head-top', swatch: PLUM,
  drawBehind(ctx, f) { maskInside(ctx, f, DARK, hood); },
  draw(ctx, f) {
    beginHelmet(ctx, f, maskOpening, 1.8);
    hood(ctx); fillStroke(ctx, PLUM, EDGE);
    // feather marks on the forehead
    ctx.strokeStyle = LIGHT; ctx.lineWidth = 1.6;
    for (const [x, y] of [[-19, 2], [-9, 0], [1, -1], [12, 0], [22, 1], [-23, 11]]) { ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.quadraticCurveTo(x, y + 4.5, x + 3, y); ctx.stroke(); }
    ctx.restore();
    mouthEdge(ctx, f, EDGE, hood);
    // discs and beak in the face frame, so they stay round the eyes in every pose
    ctx.save(); clipOutsideFace(ctx, f, maskOpening);
    inFaceFrame(ctx, f, c => {
      c.lineJoin = 'round';
      for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * 8.6, -2.4, 12, 13.4, 0, 0, Math.PI * 2); c.lineWidth = 1.5; fillStroke(c, GOLD, GOLD_EDGE); }
      c.beginPath(); eyeOpening(c); c.strokeStyle = GOLD_EDGE; c.lineWidth = 1.6; c.stroke();
    });
    ctx.restore();
    inFaceFrame(ctx, f, c => { c.lineJoin = 'round'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-2.9, 5.3); c.quadraticCurveTo(0, 4, 2.9, 5.3); c.lineTo(0, 10.2); c.closePath(); fillStroke(c, BEAK, GOLD_EDGE); });
  },
};

function feather(ctx: Ctx, x: number, y: number, turn: number, fill: string, size = 1): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(turn); ctx.scale(size, size);
  ctx.beginPath(); ctx.moveTo(-7, -10); ctx.lineTo(7, -10); ctx.quadraticCurveTo(8.5, 6, 0, 14); ctx.quadraticCurveTo(-8.5, 6, -7, -10); ctx.closePath(); fillStroke(ctx, fill, EDGE);
  ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(0, 9); ctx.lineWidth = 0.9; ctx.stroke();
  ctx.restore();
}
function begin(ctx: Ctx, f: PartFrame): void { ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 1.4; }

/** Swing strength of the feather rows behind the body. */
const CAPE = 0.7;

/** Cape of three rows of feathers, closed on the chest with a gold crescent moon. */
export const feathercape: SkinPart = {
  id: 'feathercape', anchor: 'body', swatch: MID, swing: CAPE,
  drawBehind(ctx, f) {
    begin(ctx, f);
    const p = swingPath(ctx, f, [0, -8], [0, 30], CAPE, 1);
    for (const [w, y, n, fill] of [[31, 29, 7, DARK], [31.5, 15, 7, MID], [28, 1, 6, PLUM]] as const) for (let i = 0; i < n; i++) {
      const x = -w + 2 * w * i / (n - 1); p.rigid(x, y, () => { feather(ctx, x, y, -x / 62, fill); });
    }
    ctx.restore();
  },
  draw(ctx, f) {
    begin(ctx, f);
    // short feathers over both shoulders, open at the front
    for (const s of [-1, 1] as const) {
      const at = (y: number): number => { const e = edgesAt(f, y, 26); return s < 0 ? e.left : e.right; };
      for (const [k, y, turn, fill] of [[0.98, 4, -0.5, MID], [0.68, 4, -0.3, PLUM], [0.38, 5, -0.12, PLUM]] as const) feather(ctx, at(y) * k, y, s * turn, fill, 0.8);
    }
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(0, 11, 8.6, 0.75, Math.PI * 2 - 0.75); ctx.quadraticCurveTo(-3.5, 11, 6.3, 16.9); ctx.closePath(); fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.restore();
  },
};
