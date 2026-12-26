import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { wrapBand } from '../wrap-band';
import { beginHat, fillStroke } from './hat';
import { line } from '../../drawing-primitives';

const WHITE = '#fffdf6', INK = '#4a3b36', RED = '#ee3b4a', BLUE = '#2f6fe0', SKIN = '#f0b184', SKIN_LINE = '#a8623a';
const LEATHER = '#8a4b22', LEATHER_EDGE = '#43210c', BRASS = '#ffce4a';

/** Wide terry sweatband with two stripes; no knot, unlike the headbands. */
export const sweatband: SkinPart = {
  id: 'sweatband', anchor: 'head-top', swatch: WHITE,
  draw(ctx, f) {
    beginHat(ctx, f, false, 1.8);
    const arc = (y: number): void => { ctx.moveTo(-23, y); ctx.quadraticCurveTo(0, y - 6, 23, y); };
    ctx.beginPath(); arc(2); ctx.quadraticCurveTo(25, 7, 23, 13); ctx.quadraticCurveTo(0, 7, -23, 13); ctx.quadraticCurveTo(-25, 7, -23, 2);
    ctx.closePath(); fillStroke(ctx, WHITE, INK);
    ctx.lineCap = 'butt'; ctx.lineWidth = 2.2;
    for (const [y, color] of [[5.6, RED], [9.6, BLUE]] as const) { ctx.beginPath(); arc(y); ctx.strokeStyle = color; ctx.stroke(); }
    ctx.restore();
  },
};

/**
 * White shirt with a printed muscle torso, held by a wide lifting belt with a brass buckle. The belt belongs to the shirt:
 * both sit in the body slot.
 */
export const muscleshirt: SkinPart = {
  id: 'muscleshirt', anchor: 'body', swatch: SKIN, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = WHITE; ctx.fillRect(-42, -2, 84, 32);
    // neckline
    ctx.beginPath(); ctx.moveTo(-14, -2); ctx.quadraticCurveTo(0, 7, 14, -2); ctx.strokeStyle = RED; ctx.lineWidth = 2.4; ctx.stroke();
    // printed torso, narrower than the shirt so the print reads as a print
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-20, 5); ctx.quadraticCurveTo(-9, 3, 0, 7); ctx.quadraticCurveTo(9, 3, 20, 5);
    ctx.quadraticCurveTo(21, 14, 14, 18); ctx.lineTo(13, 32); ctx.lineTo(-13, 32); ctx.lineTo(-14, 18); ctx.quadraticCurveTo(-21, 14, -20, 5);
    ctx.closePath(); fillStroke(ctx, SKIN, SKIN_LINE);
    // chest
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-17, 11); ctx.quadraticCurveTo(-9, 18, 0, 13); ctx.quadraticCurveTo(9, 18, 17, 11); ctx.stroke();
    line(ctx, 0, 7, 0, 28, SKIN_LINE, 1.6);
    // six-pack
    for (const s of [-1, 1]) for (const y of [16.5, 21, 25.5]) {
      ctx.beginPath(); ctx.roundRect(s < 0 ? -9.5 : 1.5, y, 8, 3.6, 1.6); fillStroke(ctx, '#ffcba3', SKIN_LINE);
    }
    // lifting belt
    ctx.fillStyle = LEATHER; ctx.strokeStyle = LEATHER_EDGE; ctx.lineWidth = 1.8;
    wrapBand(ctx, f, 28, 37, 33);
    ctx.setLineDash([2.4, 2]); line(ctx, -31, 30.4, 31, 30.4, '#d39a5e', 1); line(ctx, -31, 34.8, 31, 34.8, '#d39a5e', 1); ctx.setLineDash([]);
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(-7, 27.5, 14, 10, 2); fillStroke(ctx, BRASS, LEATHER_EDGE);
    ctx.beginPath(); ctx.roundRect(-3.5, 30.2, 7, 4.6, 1); fillStroke(ctx, LEATHER, LEATHER_EDGE);
    ctx.restore();
  },
};
