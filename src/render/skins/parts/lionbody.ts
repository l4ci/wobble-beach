import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { arm, pawFeet, tailSwing, tentacle } from './limbs';

const FILL = '#d9a150', EDGE = '#5e3a10', BELLY = '#f3dcae', FUR = '#b9782a';
/** Swing strength of the tail: thin with a heavy tuft, low enough to stay in sight below the arm. */
const TAIL = 0.7;

/** Fur strokes: short arcs on back and sides (start, control point, end). */
const STROKES = [
  [-30, 6, -33, 10, -31, 14], [-22, 12, -25, 16, -23, 20], [-33, 22, -36, 26, -34, 30],
  [-24, 28, -27, 32, -25, 36], [-14, 22, -17, 26, -15, 30], [-15, 6, -18, 9, -16, 13],
] as const;

/**
 * Lion costume: tawny fur suit with a cream belly toward the facing side (`facing`, +x = front), a few
 * fur strokes and a small chest tuft in the mane colour at the neckline. The tail lies low behind the back arm and ends in a
 * tuft of the mane colour; arms and feet end in cream paws. The neckline stays below the face.
 */
export const lionbody: SkinPart = {
  id: 'lionbody', anchor: 'body', swatch: FILL, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    const tail = swingPath(ctx, tailSwing(f), [-15, 37], [-29, 40], TAIL, f.facing);
    tentacle(ctx, [[-12, 34], [-18, 40], [-24, 41], [-29, 39.5], [-31, 39], [-32, 38], [-33, 37]], 2.4, 2, f.tint?.fill ?? FILL, edge, tail);
    ctx.beginPath(); tail.moveTo(-30, 39.5); tail.quadraticCurveTo(-33, 45, -40, 42); tail.lineTo(-38, 40.5); tail.quadraticCurveTo(-42, 38, -42, 33);
    tail.quadraticCurveTo(-39, 34, -37, 35); tail.lineTo(-37, 32); tail.quadraticCurveTo(-29, 33, -30, 39.5); ctx.closePath(); fillStroke(ctx, FUR, edge);
    arm(ctx, f, 'front', f.tint?.fill ?? FILL, edge, BELLY, true);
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
    arm(ctx, f, 'back', fill, edge, BELLY, true);
    ctx.restore();
  },
};
