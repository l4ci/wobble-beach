import { applyBodyTransform, beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';
import { fillStroke } from './hat';

const SCALE = '#2f9fd0', DEEP = '#2479b5', EDGE = '#12466f', FIN = '#ff9d7a', FIN_EDGE = '#a3452d', PEARL = '#ffffff', PEARL_EDGE = '#8093a8', SHINE = '#d5e6f5';

/** Swing strength of the tail fin. */
const FINS = 0.6;

/** Fish tail over the lower body: rows of blue scales under a wavy coral hem, a wide tail fin beside the foot (+x = front). */
export const merfolktail: SkinPart = {
  id: 'merfolktail', anchor: 'body', swatch: SCALE, clipToBody: true, swing: FINS,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const p = swingPath(ctx, f, [0, 30], [0, 42], FINS, f.facing);
    for (const s of [-1, 1]) {
      ctx.beginPath(); p.moveTo(s * 14, 30); p.quadraticCurveTo(s * 30, 26, s * 42, 10); p.quadraticCurveTo(s * 40, 19, s * 42, 27); p.quadraticCurveTo(s * 37, 29, s * 38, 36); p.quadraticCurveTo(s * 26, 37, s * 14, 39); ctx.closePath(); fillStroke(ctx, FIN, FIN_EDGE);
      ctx.lineWidth = 1.3; ctx.beginPath(); p.moveTo(s * 28, 29); p.lineTo(s * 38, 20); p.moveTo(s * 28, 33); p.lineTo(s * 36, 31); ctx.stroke(); ctx.lineWidth = 1.8;
    }
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.rect(-41, 4, 82, 40); ctx.clip();
    ctx.fillStyle = DEEP; ctx.fillRect(-41, 10, 82, 34);
    for (let row = 4; row >= 0; row--) for (let i = 0; i < 9; i++) {
      const x = -40 + i * 10 + (row % 2) * 5, y = 11 + row * 7;
      if (x > 41) continue;
      ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.lineTo(x + 5, y); ctx.quadraticCurveTo(x + 5, y + 8, x, y + 9); ctx.quadraticCurveTo(x - 5, y + 8, x - 5, y); ctx.closePath(); fillStroke(ctx, row % 2 ? DEEP : SCALE, EDGE);
    }
    ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-41, 6); ctx.quadraticCurveTo(0, 12, 41, 6); ctx.lineTo(41, 13);
    for (let i = 0; i < 6; i++) { const x = 41 - i * 13.67; ctx.quadraticCurveTo(x - 6.8, 21, x - 13.67, 13 + (i === 2 ? 2 : 0)); }
    ctx.closePath(); fillStroke(ctx, FIN, FIN_EDGE);
    ctx.restore();
  },
};

/** The lower loop of the necklace sways a little. */
const LOOP = 0.5;

/** Pearl necklace from side to side with one large pearl in the middle. Symmetric. */
export const pearlnecklace: SkinPart = {
  id: 'pearlnecklace', anchor: 'neck', swatch: PEARL, swing: LOOP,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineWidth = 1.1;
    const e = edgesAt(f, 5, 27), p = swingPath(ctx, f, [0, 5], [0, 13], LOOP, 1), n = 11;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = e.left + (e.right - e.left) * t, y = 5 + 4 * t * (1 - t) * 7, r = i === 5 ? 4.4 : 2.7;
      p.rigid(x, y, () => { ctx.beginPath(); ctx.arc(x, y + (i === 5 ? 1.5 : 0), r, 0, Math.PI * 2); fillStroke(ctx, PEARL, PEARL_EDGE); ctx.beginPath(); ctx.arc(x + r * 0.25, y + (i === 5 ? 1.5 : 0) + r * 0.3, r * 0.35, 0, Math.PI * 2); ctx.fillStyle = SHINE; ctx.fill(); });
    }
    ctx.restore();
  },
};
