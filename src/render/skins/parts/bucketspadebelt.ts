import { wrapBand } from '../wrap-band';
import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { SAND, SAND_EDGE, SAND_GRAIN, TOY_RED, TOY_RED_EDGE } from './sandcastlehat';

/** Swing strength of the bucket: short handle and a stiff toy, so low. */
const STRENGTH = 0.7;
const RIM = '#f0645a', HANDLE = '#2f7fd6', HANDLE_EDGE = '#143f85', BLADE = '#2f7fd6', BLADE_EDGE = '#143f85';
const GRIP = '#f2c230', GRIP_EDGE = '#8a6200';

/**
 * Bucket-and-spade belt: narrow sand-coloured strap around the waist; a red toy bucket with handle and some sand hangs
 * on the facing side, a blue toy spade with a yellow grip sits on the other side. Oriented via `facing` (+x bucket at
 * the front on side 0); the strap follows the body outline. Red and sand are shared with the sandcastle hat.
 */
export const bucketspadebelt: SkinPart = {
  id: 'bucketspadebelt',
  anchor: 'body', swatch: TOY_RED, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? TOY_RED, edge = f.tint?.edge ?? TOY_RED_EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineWidth = 1.2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // strap
    ctx.fillStyle = SAND; ctx.strokeStyle = SAND_EDGE;
    wrapBand(ctx, f, 3, 8, 24);
    ctx.scale(f.facing, 1);
    // spade at the back: shaft behind the strap, blade pointing down
    ctx.save(); ctx.translate(-15, 5.5); ctx.rotate(0.32);
    ctx.beginPath(); ctx.roundRect(-1.3, -11, 2.6, 13, 1.2); fillStroke(ctx, GRIP, GRIP_EDGE);
    ctx.beginPath(); ctx.roundRect(-3.2, -13.5, 6.4, 3, 1.4); fillStroke(ctx, GRIP, GRIP_EDGE);
    ctx.beginPath(); ctx.moveTo(-4.2, 2); ctx.lineTo(4.2, 2); ctx.lineTo(3.8, 10); ctx.quadraticCurveTo(0, 14.5, -3.8, 10); ctx.closePath();
    fillStroke(ctx, BLADE, BLADE_EDGE);
    ctx.restore();
    // loop over the spade shaft
    ctx.beginPath(); ctx.rect(-18, 2.6, 5, 6); fillStroke(ctx, SAND, SAND_EDGE);
    // bucket on the facing side: handle on the strap, conical body, light rim, sand on top
    // the bucket swings on its handle from the top of the handle with the movement (#2302)
    ctx.save(); ctx.translate(16, 3); ctx.scale(1.15, 1.15);
    const p = swingPath(ctx, f, [0, 1.5], [0, 10], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-6, 6); p.quadraticCurveTo(0, -3, 6, 6);
    ctx.strokeStyle = HANDLE_EDGE; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.strokeStyle = HANDLE; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath(); p.rigid(0, 6.4, () => ctx.ellipse(0, 6.4, 6.6, 1.6, 0, 0, Math.PI * 2)); fillStroke(ctx, SAND, SAND_EDGE);
    ctx.beginPath(); p.moveTo(-6.8, 6.6); p.lineTo(-5, 17); p.quadraticCurveTo(0, 18.4, 5, 17); p.lineTo(6.8, 6.6);
    p.quadraticCurveTo(0, 8.6, -6.8, 6.6); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); p.moveTo(-6.8, 6.6); p.quadraticCurveTo(0, 8.6, 6.8, 6.6); p.lineTo(6.5, 8.6); p.quadraticCurveTo(0, 10.6, -6.5, 8.6); ctx.closePath();
    fillStroke(ctx, RIM, edge);
    ctx.fillStyle = SAND_GRAIN;
    for (const [x, y] of [[-2, 13], [2.5, 14.5]] as const) { ctx.beginPath(); p.rigid(x, y, () => ctx.arc(x, y, 0.8, 0, Math.PI * 2)); ctx.fill(); }
    ctx.restore();
    ctx.restore();
  },
};
