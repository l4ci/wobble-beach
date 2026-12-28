import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';
import { fillStroke } from './hat';
import { beginHelmet, inFaceFrame, maskInside, maskOpening, mouthEdge } from './helmet-face';
import { dot } from '../../drawing-primitives';

const WHITE = '#f6f4ee', BLACK = '#2b2a30', EDGE = '#4c4a52', PINK = '#d99aa0';
const FUR = '#b3b6bf', FUR_DARK = '#7d808b', FUR_EDGE = '#4f525b';

type Ctx = CanvasRenderingContext2D;

const hood = (ctx: Ctx): void => {
  ctx.beginPath(); ctx.moveTo(-28, 26); ctx.bezierCurveTo(-32, 0, -18, -9, 0, -9); ctx.bezierCurveTo(19, -9, 32, 0, 30, 24);
  ctx.quadraticCurveTo(28, 33, 19, 31.5); ctx.quadraticCurveTo(12, 30, 9, 33.5); ctx.quadraticCurveTo(4, 30, -4, 33); ctx.quadraticCurveTo(-24, 40, -28, 26); ctx.closePath();
};

/** White hood down to the cheeks with a dark stripe over each eye, small round ears and a dark nose. Eyes and mouth stay free (+x = front). */
export const badgermask: SkinPart = {
  id: 'badgermask', anchor: 'head-top', swatch: WHITE,
  drawBehind(ctx, f) { maskInside(ctx, f, BLACK, hood); },
  draw(ctx, f) {
    beginHelmet(ctx, f, maskOpening, 1.8);
    for (const x of [-21, 23]) { dot(ctx, x, -3, 6.6, BLACK, EDGE, 1.8); dot(ctx, x, -2, 3, PINK); }
    hood(ctx); ctx.fillStyle = WHITE; ctx.fill();
    ctx.save(); hood(ctx); ctx.clip(); ctx.fillStyle = BLACK;
    ctx.beginPath(); ctx.moveTo(-3, -11); ctx.quadraticCurveTo(-12, 6, -11, 24); ctx.quadraticCurveTo(-8, 32, -2, 29); ctx.quadraticCurveTo(6, 26, 5, 14); ctx.quadraticCurveTo(4, 2, 5, -11); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(11, -11); ctx.quadraticCurveTo(14, 2, 13, 14); ctx.quadraticCurveTo(12, 26, 19, 29); ctx.quadraticCurveTo(26, 30, 27, 23); ctx.quadraticCurveTo(28, 4, 18, -11); ctx.closePath(); ctx.fill();
    ctx.restore();
    hood(ctx); ctx.strokeStyle = EDGE; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.restore();
    mouthEdge(ctx, f, EDGE, hood);
    inFaceFrame(ctx, f, c => { c.beginPath(); c.ellipse(0, 7.8, 3.6, 2.4, 0, 0, Math.PI * 2); c.lineWidth = 1; fillStroke(c, BLACK, '#17161a'); });
  },
};

/** One tuft of fur with three tips. */
function tuft(ctx: Ctx, x: number, y: number, turn: number, fill: string): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(turn);
  ctx.beginPath(); ctx.moveTo(-7.5, -8); ctx.lineTo(7.5, -8); ctx.quadraticCurveTo(8.5, 2, 5, 7); ctx.lineTo(2, 4); ctx.lineTo(0, 10); ctx.lineTo(-2.500, 4); ctx.lineTo(-6, 7); ctx.quadraticCurveTo(-8.500, 2, -7.500, -8); ctx.closePath(); fillStroke(ctx, fill, FUR_EDGE);
  ctx.restore();
}

/** Thick grey fur collar over the shoulders, in two rows. */
export const furcollar: SkinPart = {
  id: 'furcollar', anchor: 'body', swatch: FUR,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.5;
    for (const [y, n, fill] of [[10, 6, FUR_DARK], [1, 5, FUR]] as const) {
      const e = facingEdges(edgesAt(f, y, 27), f.facing), mid = (e.left + e.right) / 2, half = (e.right - e.left) / 2;
      for (let i = 0; i < n; i++) { const u = (i + 0.5) / n * 2 - 1; tuft(ctx, mid + u * half * 1.06, y + 5 * (1 - u * u), -u * 0.5, fill); }
    }
    ctx.restore();
  },
};
