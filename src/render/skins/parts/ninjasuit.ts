import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

const FILL = '#26232c', EDGE = '#6a6577', INNER = '#141218';
/** Swing strength of the knot ends: short cloth tails, a little below medium. */
const STRENGTH = 0.8;

/** Ninja suit: dark wrap jacket with a crossed collar and belt sash; the knot sits at the back via `facing`, its two ends swing with the movement (#2302), the face stays clear. */
export const ninjasuit: SkinPart = {
  id: 'ninjasuit', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Suit; a low neckline keeps the face clear
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Undershirt in the neckline
    ctx.fillStyle = INNER;
    ctx.beginPath(); ctx.moveTo(-13, -2); ctx.lineTo(13, -2); ctx.lineTo(0, 12); ctx.closePath(); ctx.fill();
    // Crossed collar: right panel over the left
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-13, -2); ctx.lineTo(-18, -2); ctx.lineTo(5, 19); ctx.lineTo(9, 19); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13, -2); ctx.lineTo(18, -2); ctx.lineTo(-5, 19); ctx.lineTo(-9, 19); ctx.closePath(); ctx.fill(); ctx.stroke();
    // Sash
    ctx.fillStyle = edge; ctx.strokeStyle = INNER; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.rect(-42, 18, 84, 6); ctx.fill(); ctx.stroke();
    // Knot with ends at the back
    ctx.scale(f.facing, 1);
    const outer = swingPath(ctx, f, [-22.5, 24.5], [-26, 30], STRENGTH, f.facing as 1 | -1);
    const inner = swingPath(ctx, f, [-18.5, 24], [-16.5, 30], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); outer.moveTo(-24, 24); outer.lineTo(-29, 34); outer.lineTo(-25, 35); outer.lineTo(-21, 25);
    inner.moveTo(-20, 24); inner.lineTo(-18, 35); inner.lineTo(-14, 34); inner.lineTo(-17, 24); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.rect(-24, 17, 7, 8); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
