import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#e2452f', EDGE = '#7a1a0e', EYE = '#1d1a20', GLINT = '#ffffff';

/** Legs at the sides of the head: root, knee, foot; rear ones first. */
const LEGS = [
  [[-14, 2], [-22, 3], [-24, 10]],
  [[-11, 4], [-18, 7], [-19, 12]],
  [[13, 2], [20, 3], [22, 9]],
  [[10, 4], [16, 7], [17, 11]],
] as const;

/** Claws: arm root, claw centre, rotation, scale; the rear one smaller, the front one larger. */
const CLAWS = [
  [[-11, -6], [-19, -24], -0.35, 0.95],
  [[11, -6], [18, -26], 0.3, 1.2],
] as const;

/**
 * Crab hat in three-quarter view: the crab shell lies flat on the crown, the legs reach down the sides of the head,
 * both claws point up. Eye stalks and the larger claw sit at the front (+x on side 0, −x on side 1
 * via `PartFrame.facing`). The eyes stay clear.
 */
export const crabclawhat: SkinPart = {
  id: 'crabclawhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const fill = tintFill(ctx, f.tint, FILL, [-27, -37, 27, 13]);
    // legs and arms: dark outline, shell colour on top
    for (const [w, style] of [[4.4, edge], [2.2, fill]] as const) {
      ctx.lineWidth = w; ctx.strokeStyle = style;
      for (const [a, b, c] of LEGS) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.stroke(); }
      for (const [[ax, ay], [cx, cy]] of CLAWS) {
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cx * 1.1, ay - 4, cx, cy + 6); ctx.stroke();
      }
    }
    // claws: thick lower finger, movable upper finger, the open notch between them
    ctx.lineWidth = 1.6;
    for (const [, [cx, cy], rot, k] of CLAWS) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(k, k); ctx.lineWidth = 1.6 / k;
      ctx.beginPath(); ctx.moveTo(0, 8);
      ctx.bezierCurveTo(-7, 6, -8, -4, -3, -10);
      ctx.quadraticCurveTo(-1, -3, 1, -2);
      ctx.quadraticCurveTo(3, -9, 6, -8);
      ctx.bezierCurveTo(9, -2, 7, 6, 0, 8); ctx.closePath();
      fillStroke(ctx, fill, edge);
      ctx.restore();
    }
    // shell: flat dish on the crown, domed a little higher at the front
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-20, 5);
    ctx.bezierCurveTo(-22, -8, -8, -13, 2, -13);
    ctx.bezierCurveTo(13, -13, 22, -7, 20, 4);
    ctx.quadraticCurveTo(0, 9, -20, 5); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // shell markings
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-12, -3); ctx.quadraticCurveTo(-2, -7, 8, -4); ctx.stroke();
    // eye stalks at the front
    for (const [x, h] of [[4, 7], [11, 8]] as const) {
      ctx.lineWidth = 1.8; ctx.strokeStyle = edge;
      ctx.beginPath(); ctx.moveTo(x, -11); ctx.lineTo(x + 1, -11 - h); ctx.stroke();
      ctx.fillStyle = EYE; ctx.beginPath(); ctx.arc(x + 1, -12 - h, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = GLINT; ctx.beginPath(); ctx.arc(x + 1.8, -12.8 - h, 0.9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },
};
