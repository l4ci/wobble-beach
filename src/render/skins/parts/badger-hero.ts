import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';
import { fillStroke } from './hat';
import { beginHelmet, eyeOpening, inFaceFrame } from './helmet-face';
import { dot } from '../../drawing-primitives';

const WHITE = '#f6f4ee', BLACK = '#2b2a30', EDGE = '#4c4a52', PINK = '#d99aa0';
const GREEN = '#2fa866', GREEN_EDGE = '#125031', CREAM = '#fff3d6';
const FUR = '#b3b6bf', FUR_DARK = '#7d808b', FUR_EDGE = '#4f525b';

type Ctx = CanvasRenderingContext2D;

/** White hood down to the cheeks with a dark stripe over each eye, small round ears and a dark nose. Eyes and mouth stay free (+x = front). */
export const badgermask: SkinPart = {
  id: 'badgermask', anchor: 'head-top', swatch: WHITE,
  draw(ctx, f) {
    beginHelmet(ctx, f, eyeOpening, 1.8);
    for (const x of [-21, 23]) { dot(ctx, x, -3, 6.6, BLACK, EDGE, 1.8); dot(ctx, x, -2, 3, PINK); }
    const hood = (): void => {
      ctx.beginPath(); ctx.moveTo(-28, 26); ctx.bezierCurveTo(-32, 0, -18, -9, 0, -9); ctx.bezierCurveTo(19, -9, 32, 0, 30, 24);
      ctx.quadraticCurveTo(28, 33, 19, 31.5); ctx.quadraticCurveTo(12, 30, 9, 33.5); ctx.quadraticCurveTo(4, 30, -4, 33); ctx.quadraticCurveTo(-24, 40, -28, 26); ctx.closePath();
    };
    hood(); ctx.fillStyle = WHITE; ctx.fill();
    ctx.save(); hood(); ctx.clip(); ctx.fillStyle = BLACK;
    ctx.beginPath(); ctx.moveTo(-3, -11); ctx.quadraticCurveTo(-12, 6, -11, 24); ctx.quadraticCurveTo(-8, 32, -2, 29); ctx.quadraticCurveTo(6, 26, 5, 14); ctx.quadraticCurveTo(4, 2, 5, -11); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(11, -11); ctx.quadraticCurveTo(14, 2, 13, 14); ctx.quadraticCurveTo(12, 26, 19, 29); ctx.quadraticCurveTo(26, 30, 27, 23); ctx.quadraticCurveTo(28, 4, 18, -11); ctx.closePath(); ctx.fill();
    ctx.restore();
    hood(); ctx.strokeStyle = EDGE; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.restore();
    inFaceFrame(ctx, f, c => { c.beginPath(); c.ellipse(0, 9.2, 3.6, 2.5, 0, 0, Math.PI * 2); c.lineWidth = 1; fillStroke(c, BLACK, '#17161a'); });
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

/** Swing strength of the two loose scarf ends. */
const ENDS = 0.8;

/** Thick plain green scarf with a big knot at the front and two short ends with a light fringe (+x = front). */
export const knotscarf: SkinPart = {
  id: 'knotscarf', anchor: 'neck', swatch: GREEN, swing: ENDS,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.4;
    const p = swingPath(ctx, f, [11, 5], [11, 11], ENDS, f.facing);
    for (const [x, y] of [[4, 10.5], [16, 11]]) {
      for (const k of [-3, 0, 3]) { ctx.beginPath(); p.moveTo(x + k, y - 1); p.lineTo(x + k * 1.2, y + 2.2); ctx.strokeStyle = CREAM; ctx.lineWidth = 1.8; ctx.stroke(); }
      ctx.lineWidth = 1.4; ctx.beginPath(); p.moveTo(9, 3); p.lineTo(x - 4.4, y); p.lineTo(x + 4.4, y); p.lineTo(16, 3); ctx.closePath(); fillStroke(ctx, GREEN, GREEN_EDGE);
    }
    const top = facingEdges(edgesAt(f, -4, 24.5), f.facing), low = facingEdges(edgesAt(f, 4, 26.5), f.facing);
    ctx.beginPath(); ctx.moveTo(top.left, -4); ctx.quadraticCurveTo(0, 3, top.right, -4); ctx.lineTo(low.right, 4); ctx.quadraticCurveTo(0, 11, low.left, 4); ctx.closePath(); fillStroke(ctx, GREEN, GREEN_EDGE);
    // folds that run into the knot
    ctx.beginPath(); ctx.moveTo(-17, 1.8); ctx.quadraticCurveTo(-4, 5, 7, 3.4); ctx.moveTo(-8, 6.4); ctx.quadraticCurveTo(0, 7, 6, 5.6); ctx.lineWidth = 1.1; ctx.stroke();
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.ellipse(12, 3, 5, 4.6, 0.2, 0, Math.PI * 2); fillStroke(ctx, GREEN, GREEN_EDGE);
    ctx.restore();
  },
};
