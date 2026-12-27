import { beginBody } from '../body-transform';
import { type SwingPath, swingPath } from '../swing';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { arm, tailSwing, tentacle } from './limbs';

const FILL = '#ecbf52', EDGE = '#7a5418', SPOT = '#b86e2a', INNER = '#f6d9a4', HOOF = '#6b3f1d', HOOF_EDGE = '#3f220d';
/** Swing strength of the tail: thin with a heavy tuft (medium). */
const TAIL = 0.9;

/** Irregular spots (points clockwise), spread over back and sides, clear of the belly. */
const PATCHES: readonly (readonly [number, number])[][] = [
  [[-17, 4], [-8, 6], [-9, 14], [-17, 15]],
  [[-30, 20], [-20, 18], [-16, 27], [-24, 32], [-33, 28]],
  [[-12, 22], [-4, 24], [-6, 33], [-13, 32]],
  [[-27, 35], [-17, 34], [-15, 41], [-28, 42]],
  [[-8, 37], [0, 38], [-2, 42], [-10, 42]],
];

/** Two spots on the upper arm of a side (-1 near, at the back; 1 far, in front); they ride on the arm `p`. */
function armSpots(ctx: CanvasRenderingContext2D, p: SwingPath, s: 1 | -1): void {
  ctx.fillStyle = SPOT;
  for (const [x, y, r] of [[29.5, 8, 2.4], [34.5, 14.5, 2.3]] as const) { ctx.beginPath(); p.rigid(s * x, y, () => ctx.arc(s * x, y, r, 0, Math.PI * 2)); ctx.fill(); }
}

/**
 * Giraffe costume: yellow suit with brown, irregular spots and a cream belly toward the facing side
 * (`facing`, +x = front). A thin tail with a brown tuft hangs at the back; spotted arms and the feet end in brown hooves.
 * The neckline stays below the face.
 */
export const giraffebody: SkinPart = {
  id: 'giraffebody', anchor: 'body', swatch: FILL, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    const tail = swingPath(ctx, tailSwing(f), [-17, 30], [-30, 33], TAIL, f.facing);
    tentacle(ctx, [[-14, 30], [-20, 30], [-26, 29], [-30, 32], [-31, 33], [-32, 34], [-33, 35]], 2.2, 1.8, f.tint?.fill ?? FILL, edge, tail);
    ctx.beginPath(); tail.moveTo(-31, 33); tail.quadraticCurveTo(-39, 33.5, -41, 40); tail.lineTo(-37.5, 39.5); tail.lineTo(-37.5, 42); tail.lineTo(-34, 40); tail.lineTo(-31.5, 42.4);
    tail.quadraticCurveTo(-28, 38, -31, 33); ctx.closePath(); fillStroke(ctx, HOOF, HOOF_EDGE);
    armSpots(ctx, arm(ctx, f, 'front', f.tint?.fill ?? FILL, edge, HOOF), 1);
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // belly
    ctx.beginPath(); ctx.ellipse(12, 27, 18, 17, 0, 0, Math.PI * 2);
    ctx.fillStyle = INNER; ctx.fill();
    // spots: round corners via an outline in the spot colour
    ctx.fillStyle = SPOT; ctx.strokeStyle = SPOT; ctx.lineWidth = 2.4;
    for (const p of PATCHES) {
      ctx.beginPath(); ctx.moveTo(p[0]![0], p[0]![1]);
      for (const [x, y] of p.slice(1)) ctx.lineTo(x, y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // neckline
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    for (const x of [-12, 14]) {
      ctx.beginPath(); ctx.moveTo(x - 8.5, 42.3); ctx.quadraticCurveTo(x - 7.5, 34, x, 33.5); ctx.quadraticCurveTo(x + 7.5, 34, x + 8.5, 42.3); ctx.closePath(); fillStroke(ctx, HOOF, HOOF_EDGE);
      ctx.beginPath(); ctx.moveTo(x, 42); ctx.lineTo(x, 37.5); ctx.stroke();
    }
    armSpots(ctx, arm(ctx, f, 'back', fill, edge, HOOF), -1);
    ctx.restore();
  },
};
