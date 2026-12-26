import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const METAL = '#e9edf4', EDGE = '#5d6778', GLASS_BACK = '#cfeaf7', RED = '#e5484d';

type Ctx = CanvasRenderingContext2D;

/** Glass bowl from the neck ring over every head shape. */
function bowl(ctx: Ctx): void {
  ctx.beginPath(); ctx.moveTo(-26, 45); ctx.bezierCurveTo(-43, 33, -42, -28, 0, -29);
  ctx.bezierCurveTo(42, -28, 43, 33, 26, 45); ctx.closePath();
}

/**
 * Astronaut helmet: a clear glass bowl around the whole head on a metal neck ring. Pale glass fills the space behind the
 * head; in front only the outline and the reflections are drawn, so the face keeps its colours. Radio with a short antenna at the back (`facing`).
 */
export const glasshelmet: SkinPart = {
  id: 'glasshelmet', anchor: 'head-top', swatch: GLASS_BACK,
  drawBehind(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    ctx.beginPath(); ctx.moveTo(-31, -12); ctx.lineTo(-34, -31); ctx.strokeStyle = EDGE; ctx.lineWidth = 2; ctx.stroke();
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(-34, -33, 3, 0, Math.PI * 2); fillStroke(ctx, RED, EDGE);
    bowl(ctx); ctx.fillStyle = GLASS_BACK; ctx.fill();
    ctx.restore();
  },
  draw(ctx, f) {
    beginHat(ctx, f, true, 2);
    bowl(ctx); ctx.strokeStyle = EDGE; ctx.stroke();
    // reflections: a long one at the back, a short one at the front edge
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(-32, 14); ctx.bezierCurveTo(-33, -4, -26, -15, -15, -21); ctx.stroke();
    ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(34, 17); ctx.quadraticCurveTo(33, 25, 30, 31); ctx.stroke();
    // radio at the rear
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(-38, 17, 9, 15, 3); fillStroke(ctx, METAL, EDGE);
    ctx.beginPath(); ctx.arc(-33.5, 22, 1.8, 0, Math.PI * 2); ctx.fillStyle = RED; ctx.fill();
    // neck ring
    ctx.beginPath(); ctx.moveTo(-28, 42); ctx.quadraticCurveTo(0, 49, 28, 42); ctx.lineTo(29, 48); ctx.quadraticCurveTo(0, 55, -29, 48);
    ctx.closePath(); fillStroke(ctx, METAL, EDGE);
    ctx.restore();
  },
};
