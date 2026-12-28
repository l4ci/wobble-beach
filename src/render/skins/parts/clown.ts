import { applyBodyTransform, beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { dot } from '../../drawing-primitives';

const RED = '#ff4f5e', ORANGE = '#ff9a2e', YELLOW = '#ffd93b', GREEN = '#46c96b', BLUE = '#3d9bff', VIOLET = '#a765f0';
const INK = '#4b2a5c', SUIT = '#fff3c4', RUFFLE = '#ffffff', RUFFLE_SHADE = '#c9d4ee';

/** Curls of the wig as x, y, radius, colour, from the back of the head over the crown to the brow (+x = front). */
const CURLS = [
  [-23, 28, 7.5, VIOLET], [-26, 17, 7.5, BLUE], [-25, 6, 8, GREEN], [-19, -3, 7.5, YELLOW], [23, 8, 6.4, VIOLET], [18, 0, 7, RED],
  [-9, -4, 7.6, ORANGE], [9, -4.5, 7.2, BLUE], [0, -4.5, 7, RED], [-15, 9, 6.4, RED], [-17, 20, 5.6, ORANGE], [-6, 4, 5, GREEN], [4, 2.4, 4.6, YELLOW], [13, 3.4, 4.4, GREEN],
] as const;

/** Curly wig in rainbow colours: one round curl per colour, big at the back and small at the brow; the face stays free. */
export const clownwig: SkinPart = {
  id: 'clownwig', anchor: 'hair', swatch: RED,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.5);
    for (const [x, y, r, c] of CURLS) {
      dot(ctx, x, y, r, c, INK, 1.5);
      ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0.6, Math.PI * 1.5); ctx.strokeStyle = INK; ctx.lineWidth = 1.1; ctx.stroke();
    }
    ctx.restore();
  },
};

/** Pale suit with big spots in all colours, pompom buttons and a wide white ruffle that stands out at the neck (+x = front). */
export const clownsuit: SkinPart = {
  id: 'clownsuit', anchor: 'body', swatch: YELLOW, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f);
    ctx.fillStyle = SUIT; ctx.fillRect(-42, -2, 84, 46);
    for (const [x, y, r, c] of [[-20, 13, 5, RED], [-10, 23, 4.4, BLUE], [-24, 27, 4.6, GREEN], [-13, 36, 5, YELLOW], [21, 15, 4.6, VIOLET], [17, 27, 4.8, ORANGE], [27, 25, 4, BLUE], [15, 39, 4.6, RED], [-3, 13, 3.4, ORANGE]] as const) dot(ctx, x, y, r, c);
    for (const [y, c] of [[17, RED], [26.5, BLUE], [36, GREEN]] as const) dot(ctx, 5, y, 3.8, c, INK, 1.4);
    ctx.restore();
  },
  drawOver(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // ruffle: seven round folds on a flat arc
    const n = 7, at = (i: number): [number, number] => { const x = -33 + i * 66 / n; return [x, 7 - 6 * (x / 33) ** 2]; };
    ctx.beginPath(); ctx.moveTo(-26, -4); ctx.quadraticCurveTo(-35, -4, -33, 1);
    for (let i = 1; i <= n; i++) { const [x0, y0] = at(i - 1), [x1, y1] = at(i); ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 8, x1, y1); }
    ctx.quadraticCurveTo(35, -4, 26, -4); ctx.quadraticCurveTo(0, 4, -26, -4); ctx.closePath(); ctx.lineWidth = 1.5; fillStroke(ctx, RUFFLE, INK);
    ctx.strokeStyle = RUFFLE_SHADE; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 1; i < n; i++) { const [x, y] = at(i); ctx.moveTo(x, y - 1.4); ctx.lineTo(x * 0.86, y - 5); }
    ctx.stroke();
    ctx.restore();
  },
};
