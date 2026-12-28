import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { PartFrame, SkinPart } from '../types';
import { edgesAt } from '../wrap-band';
import { fillStroke } from './hat';

const PLUM = '#6b5aa8', DARK = '#3a2f6e', MID = '#4b3d86', EDGE = '#241b4a', GOLD = '#ffd25a', GOLD_EDGE = '#8a6200';

type Ctx = CanvasRenderingContext2D;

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
