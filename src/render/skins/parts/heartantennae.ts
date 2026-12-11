import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Springy stalks with light hearts: they bob a bit more than medium. */
const STRENGTH = 1.1;
const FILL = '#e8304f', EDGE = '#8c1530', BAND = '#ff7aa2', BAND_EDGE = '#a8234d', STALK = '#5a2340';

/** Heart with the tip at the bottom, centre (x, y), half width s. */
function heart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.beginPath(); ctx.moveTo(x, y + s * 0.95);
  ctx.bezierCurveTo(x - s * 1.3, y + s * 0.1, x - s * 0.95, y - s * 1.05, x, y - s * 0.4);
  ctx.bezierCurveTo(x + s * 0.95, y - s * 1.05, x + s * 1.3, y + s * 0.1, x, y + s * 0.95);
  ctx.closePath();
}

/**
 * Valentine's headband: pink band with two springy antennae, each topped by a red heart. The front antenna
 * leans forward (+x on side 0, −x on side 1 via `PartFrame.facing`). The band lies on the crown; the eyes stay clear.
 */
export const heartantennae: SkinPart = {
  id: 'heartantennae',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 2);
    // antennae: slightly wavy springs, upright at the back (−x), leaning forward at the front
    const stalks: readonly (readonly [number, number, number, number, number, number])[] = [
      [-9, 3, -17, -12, -14, -25],
      [9, 3, 12, -12, 20, -23],
    ];
    // each stalk bends from its foot on the band; its heart rides on the tip
    const [back, front] = [swingPath(ctx, f, [-10, 0], [-15, -13], STRENGTH, f.facing as 1 | -1),
      swingPath(ctx, f, [9, 0], [14, -12], STRENGTH, f.facing as 1 | -1)];
    for (const [ink, width] of [[STALK, 2.6]] as const) {
      ctx.strokeStyle = ink; ctx.lineWidth = width; ctx.beginPath();
      stalks.forEach(([x0, y0, cx, cy, x1, y1], i) => {
        const p = i === 0 ? back : front;
        p.moveTo(x0, y0); p.quadraticCurveTo(cx, cy, x1, y1);
      });
      ctx.stroke();
    }
    // hearts at the tips
    ctx.lineWidth = 1.5;
    back.rigid(-14, -25, () => { heart(ctx, -14, -29, 6.5); fillStroke(ctx, fill, edge); });
    front.rigid(20, -23, () => { heart(ctx, 20, -27, 6.5); fillStroke(ctx, fill, edge); });
    ctx.fillStyle = '#ffd3df';
    back.rigid(-14, -25, () => { ctx.beginPath(); ctx.ellipse(-16.5, -31, 1.6, 1.1, -0.5, 0, Math.PI * 2); ctx.fill(); });
    front.rigid(20, -23, () => { ctx.beginPath(); ctx.ellipse(17.5, -29, 1.6, 1.1, -0.5, 0, Math.PI * 2); ctx.fill(); });
    // band
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(-23, 2, 46, 7, 3); fillStroke(ctx, BAND, BAND_EDGE);
    ctx.restore();
  },
};
