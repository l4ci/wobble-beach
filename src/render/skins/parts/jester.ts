import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';
import { beginHat, fillStroke } from './hat';

const TEAL = '#1f9aa3', TEAL_EDGE = '#0c4f57', PLUM = '#a43d8f', PLUM_EDGE = '#561c4b', BELL = '#ffd04a', BELL_EDGE = '#8a6200';

type Ctx = CanvasRenderingContext2D;

function bell(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); fillStroke(ctx, BELL, BELL_EDGE);
  ctx.beginPath(); ctx.moveTo(x - r * 0.6, y + r * 0.25); ctx.lineTo(x + r * 0.6, y + r * 0.25); ctx.moveTo(x, y + r * 0.25); ctx.lineTo(x, y + r * 0.8); ctx.stroke();
}

/** Swing strength of the two horns with their bells. */
const HORNS = 0.8;

/** Two-coloured cap with two drooping horns, a bell on each, over a pointed rim (+x = front). */
export const jestercap: SkinPart = {
  id: 'jestercap', anchor: 'head-top', swatch: TEAL, swing: HORNS,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    for (const [s, fill, edge] of [[-1, TEAL, TEAL_EDGE], [1, PLUM, PLUM_EDGE]] as const) {
      const p = swingPath(ctx, f, [s * 20, -24], [s * 36, -14], HORNS, f.facing);
      ctx.beginPath(); p.moveTo(0, -12); p.bezierCurveTo(s * 5, -34, s * 28, -38, s * 38, -14); p.lineTo(s * 33, -11); p.bezierCurveTo(s * 27, -20, s * 20, -14, s * 24, 3); ctx.lineTo(0, 4); ctx.closePath(); fillStroke(ctx, fill, edge);
      p.rigid(s * 37, -9, () => { ctx.lineWidth = 1.3; bell(ctx, s * 37, -9, 5); ctx.lineWidth = 1.8; });
    }
    // pointed rim
    ctx.beginPath(); ctx.moveTo(-25, 1); ctx.quadraticCurveTo(0, -6, 25, 0); ctx.lineTo(25, 6); ctx.lineTo(19, 11); ctx.lineTo(12.5, 4.5); ctx.lineTo(6, 6.5); ctx.lineTo(0, 3.5); ctx.lineTo(-7, 9); ctx.lineTo(-13, 5); ctx.lineTo(-20, 13); ctx.lineTo(-25, 7); ctx.closePath(); ctx.lineWidth = 1.6; fillStroke(ctx, BELL, BELL_EDGE);
    ctx.restore();
  },
};

/** Suit in two colours that change sides at the waist, with a pointed collar and small bells (+x = front). */
export const jestersuit: SkinPart = {
  id: 'jestersuit', anchor: 'body', swatch: PLUM, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.6;
    for (const [x, y, h, fill, edge] of [[-41, -3, 27, PLUM, PLUM_EDGE], [3, -3, 27, TEAL, TEAL_EDGE], [-41, 24, 20, TEAL, TEAL_EDGE], [3, 24, 20, PLUM, PLUM_EDGE]] as const) { ctx.beginPath(); ctx.rect(x, y, x < 0 ? 44 : 38, h); fillStroke(ctx, fill, edge); }
    for (const y of [15, 24, 33]) { ctx.beginPath(); ctx.moveTo(3, y - 4); ctx.lineTo(6.5, y); ctx.lineTo(3, y + 4); ctx.lineTo(-0.5, y); ctx.closePath(); ctx.lineWidth = 1.2; fillStroke(ctx, BELL, BELL_EDGE); }
    const e = facingEdges(edgesAt(f, 0, 27), f.facing), w = (e.right - e.left) / 4;
    for (let i = 0; i < 4; i++) {
      const x = e.left + i * w, low = i === 1 || i === 2 ? 12 : 9; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x - 1, -3); ctx.quadraticCurveTo(x + w / 2, 1, x + w + 1, -3); ctx.lineTo(x + w / 2, low); ctx.closePath(); fillStroke(ctx, i % 2 ? PLUM : TEAL, i % 2 ? PLUM_EDGE : TEAL_EDGE);
      ctx.lineWidth = 1; bell(ctx, x + w / 2, low + 1, 2.8);
    }
    ctx.restore();
  },
};
