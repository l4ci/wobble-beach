import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';
import { beginHat, fillStroke } from './hat';
import { dot } from '../../drawing-primitives';

const GREEN = '#1f9d63', EDGE = '#0f3f2b', SHINE = '#8df0b4', DEEP = '#0c5a52', AMBER = '#ffc93c', AMBER_EDGE = '#6b4700', GLASS = '#bfeaff';

/** Swing strength of the thin feelers. */
const FEELER = 0.9;

/** Green cap with two feelers and round goggles pushed up on the forehead (+x = front). */
export const beetlegoggles: SkinPart = {
  id: 'beetlegoggles', anchor: 'head-top', swatch: GREEN, swing: FEELER,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    for (const s of [-1, 1] as const) {
      const p = swingPath(ctx, f, [s * 9, -8], [s * 16, -22], FEELER, f.facing);
      ctx.beginPath(); p.moveTo(s * 9, -3); p.bezierCurveTo(s * 10, -18, s * 16, -25, s * 26, -26); ctx.strokeStyle = EDGE; ctx.lineWidth = 3; ctx.stroke();
      p.rigid(s * 28, -26, () => { dot(ctx, s * 28, -26, 4.4, AMBER, EDGE, 1.6); });
    }
    ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(-28, 14); ctx.quadraticCurveTo(-27, -7, 0, -7.500); ctx.quadraticCurveTo(26, -7, 28, 11); ctx.quadraticCurveTo(14, 5, 1, 5); ctx.quadraticCurveTo(-16, 6, -28, 14); ctx.closePath(); fillStroke(ctx, GREEN, EDGE);
    for (const x of [-5, 13]) {
      dot(ctx, x, 1, 8.2, AMBER, AMBER_EDGE, 1.6); dot(ctx, x, 1, 5.2, GLASS, AMBER_EDGE, 1.2);
      ctx.beginPath(); ctx.moveTo(x - 2.6, 1.6); ctx.lineTo(x + 0.6, -2); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke();
    }
    ctx.restore();
  },
};

/** Two shiny wing covers, worn like a cape and held by a strap with a round clasp. */
export const wingcase: SkinPart = {
  id: 'wingcase', anchor: 'body', swatch: GREEN,
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      const g = ctx.createLinearGradient(s * 14, -14, s * 40, 34); g.addColorStop(0, SHINE); g.addColorStop(0.4, GREEN); g.addColorStop(1, DEEP);
      ctx.beginPath(); ctx.moveTo(s * 5, -12); ctx.bezierCurveTo(s * 30, -20, s * 44, 4, s * 40.500, 40); ctx.quadraticCurveTo(s * 26, 42, s * 6, 32); ctx.closePath(); ctx.lineWidth = 1.8; fillStroke(ctx, g, EDGE);
      ctx.beginPath(); ctx.moveTo(s * 32, 0); ctx.quadraticCurveTo(s * 37, 11, s * 36.500, 27); ctx.strokeStyle = '#d9ffe6'; ctx.lineWidth = 2.2; ctx.stroke();
    }
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // front edges of the covers over both shoulders, joined by the strap
    const top = edgesAt(f, -8, 23), low = edgesAt(f, 16, 30);
    for (const [s, x, x2] of [[-1, top.left, low.left], [1, top.right, low.right]]) {
      ctx.beginPath(); ctx.moveTo(x, -8); ctx.quadraticCurveTo(s * 15, -2, s * 13, 5); ctx.quadraticCurveTo(s * 22, 7, x2, 16); ctx.closePath(); ctx.lineWidth = 1.6; fillStroke(ctx, GREEN, EDGE);
    }
    ctx.beginPath(); ctx.moveTo(-14, 3); ctx.quadraticCurveTo(0, 8, 14, 3); ctx.strokeStyle = EDGE; ctx.lineWidth = 4; ctx.stroke();
    dot(ctx, 0, 6, 4.2, AMBER, AMBER_EDGE, 1.4);
    ctx.restore();
  },
};
