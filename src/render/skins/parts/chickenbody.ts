import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

/** Swing strength of the wattle: a short flap of skin, so low. */
const STRENGTH = 0.6;
const FILL = '#fbf8f0', EDGE = '#9a8f78', FEATHER = '#d6ccb6', WATTLE = '#e0302c', WATTLE_EDGE = '#7a1412';

/**
 * Chicken costume: white feather suit with scaled rows of feathers and a folded wing at the side; a red wattle in
 * comb red sits at the front of the neckline (`facing`, +x = front). The neckline stays below the face.
 */
export const chickenbody: SkinPart = {
  id: 'chickenbody', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // scaled rows of feathers, staggered
    ctx.strokeStyle = FEATHER; ctx.lineWidth = 1.2;
    for (const [y, off] of [[12, 0], [22, 5], [32, 0], [42, 5]] as const) {
      for (let x = -42 + off; x + 10 <= 42; x += 10) { ctx.beginPath(); ctx.arc(x + 5, y - 4, 5, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); }
    }
    // folded wing: root at the front of the shoulder, feather tips pointing back and down
    ctx.beginPath(); ctx.moveTo(6, 10);
    ctx.bezierCurveTo(-6, 6, -22, 14, -28, 30);
    ctx.lineTo(-22, 28); ctx.lineTo(-20, 34); ctx.lineTo(-13, 30); ctx.lineTo(-10, 35);
    ctx.bezierCurveTo(2, 30, 10, 20, 6, 10); ctx.closePath();
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1.2;
    for (const [x0, y0, x1, y1] of [[2, 16, -18, 26], [3, 23, -10, 30]] as const) {
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2, y0 + 1, x1, y1); ctx.stroke();
    }
    // neckline
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    // wattle at the front of the neckline; it flops from its root with the movement (#2302)
    const p = swingPath(ctx, f, [13, 2.5], [15, 8], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(13, 2.5);
    p.bezierCurveTo(18, 4, 18, 11, 15, 12); p.bezierCurveTo(12, 11, 11, 6, 13, 2.5); ctx.closePath();
    ctx.fillStyle = WATTLE; ctx.strokeStyle = WATTLE_EDGE; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
