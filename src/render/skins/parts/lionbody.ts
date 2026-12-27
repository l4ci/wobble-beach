import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { arm, pawFeet, tentacle } from './limbs';

const FILL = '#d9a150', EDGE = '#5e3a10', BELLY = '#f3dcae', FUR = '#b9782a';

/** Fur strokes: short arcs on back and sides (start, control point, end). */
const STROKES = [
  [-30, 6, -33, 10, -31, 14], [-22, 12, -25, 16, -23, 20], [-33, 22, -36, 26, -34, 30],
  [-24, 28, -27, 32, -25, 36], [-14, 22, -17, 26, -15, 30], [-15, 6, -18, 9, -16, 13],
] as const;

/**
 * Lion costume: tawny fur suit with a cream belly toward the facing side (`facing`, +x = front), a few
 * fur strokes and a small chest tuft in the mane colour at the neckline. The tail rises behind the back and ends in a
 * tuft of the mane colour; arms and feet end in cream paws. The neckline stays below the face.
 */
export const lionbody: SkinPart = {
  id: 'lionbody', anchor: 'body', swatch: FILL, clipToBody: true,
  drawBehind(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    tentacle(ctx, [[-16, 34], [-26, 40], [-38, 38], [-37, 25], [-36.5, 19], [-36, 15], [-36, 11]], 2.6, 2, f.tint?.fill ?? FILL, edge);
    ctx.beginPath(); ctx.moveTo(-35.5, 15); ctx.quadraticCurveTo(-42.5, 13, -41, 4); ctx.lineTo(-38.8, 6.5); ctx.quadraticCurveTo(-38.5, 1, -35, -2.5);
    ctx.quadraticCurveTo(-33.8, 1.5, -33.2, 5.5); ctx.lineTo(-31, 3.5); ctx.quadraticCurveTo(-28.5, 12, -35.5, 15); ctx.closePath(); fillStroke(ctx, FUR, edge);
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // belly with jagged fur edge
    ctx.beginPath(); ctx.moveTo(-2, 30);
    ctx.quadraticCurveTo(-3, 12, 10, 8);
    ctx.lineTo(13, 11); ctx.lineTo(16, 7); ctx.lineTo(19, 10); ctx.lineTo(23, 7);
    ctx.quadraticCurveTo(32, 14, 31, 30); ctx.quadraticCurveTo(30, 43, 14, 43.5); ctx.quadraticCurveTo(-1, 43, -2, 30);
    ctx.closePath(); ctx.fillStyle = BELLY; ctx.fill();
    // fur strokes
    ctx.strokeStyle = FUR; ctx.lineWidth = 1.4;
    for (const [x0, y0, cx, cy, x1, y1] of STROKES) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy, x1, y1); ctx.stroke(); }
    // chest tuft in the mane colour below the neckline
    ctx.fillStyle = FUR;
    ctx.beginPath(); ctx.moveTo(4, 1); ctx.lineTo(8, 9); ctx.lineTo(11, 3); ctx.lineTo(14, 10); ctx.lineTo(17, 3); ctx.lineTo(21, 8); ctx.lineTo(24, 0); ctx.closePath(); ctx.fill();
    // neckline
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    pawFeet(ctx, BELLY, edge);
    arm(ctx, 'resting', fill, edge, BELLY, true); arm(ctx, 'front', fill, edge, BELLY, true);
    ctx.restore();
  },
};
