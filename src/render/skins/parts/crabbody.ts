import { beginBody } from '../body-transform';
import { LIMB_SWING, swingPath } from '../swing';
import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';
import { type Tube, tubes } from './thin-limbs';

const FILL = '#e2452f', EDGE = '#7a1a0e', PLATE = '#f6a487', PLATE_EDGE = '#b8543c';

/** Legs of one side, from the shell to the pointed foot. */
const LEGS: readonly Tube[] = [[3, 20, 20, 36, 21, 39.5, 30], [3, 18, 27, 32, 29.5, 36, 38.5], [3, 14, 34, 24, 36, 27, 40.3]];

/** Big open claw on its arm, swinging from the shoulder; `s` is the side (-1 near, at the back; 1 far, in front). */
function claw(ctx: CanvasRenderingContext2D, f: PartFrame, s: 1 | -1, fill: string, edge: string): void {
  const p = swingPath(ctx, f, [s * 26.5, 9.5], [s * 34, 3], LIMB_SWING, f.facing);
  tubes(ctx, [[4.5, s * 26.5, 9.5, s * 32, 13, s * 34, 7]], fill, edge, [], p);
  // Claw like on the hat: thick lower finger, open notch, movable upper finger
  p.rigid(s * 34, 7, () => {
    ctx.save(); ctx.translate(s * 33, -0.5); ctx.scale(s, 1); ctx.rotate(0.12);
    ctx.beginPath(); ctx.moveTo(0, 9); ctx.bezierCurveTo(-8, 7, -9, -4, -4, -11); ctx.quadraticCurveTo(-1.5, -4, 0.5, -2.5);
    ctx.quadraticCurveTo(3, -9.5, 6, -9); ctx.bezierCurveTo(9.5, -2, 7.5, 7, 0, 9); ctx.closePath(); fillStroke(ctx, fill, edge);
    ctx.restore();
  });
}

/**
 * Crab costume: red shell suit with light, horizontally segmented belly plates toward the facing side (`facing`, +x = front)
 * and a big open claw on each side. Three bent legs per side come out from under the shell. The neckline stays below the face.
 */
export const crabbody: SkinPart = {
  id: 'crabbody', anchor: 'body', swatch: FILL, clipToBody: true, swing: LIMB_SWING,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    for (const s of [-1, 1]) tubes(ctx, LEGS.map(([w, ...p]) => [w, ...p.map((v, i) => i % 2 ? v : v * s)] as const), f.tint?.fill ?? FILL, f.tint?.edge ?? EDGE);
    claw(ctx, f, 1, f.tint?.fill ?? FILL, f.tint?.edge ?? EDGE);
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // shell dots on the back
    ctx.fillStyle = edge;
    for (const [x, y, r] of [[-16, 8, 1.6], [-22, 18, 1.4], [-13, 14, 1.2]] as const) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    // belly plates: oval shield with cross segments
    ctx.beginPath(); ctx.ellipse(11, 25, 19, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = PLATE; ctx.strokeStyle = PLATE_EDGE; ctx.lineWidth = 1.3; ctx.fill(); ctx.stroke();
    for (const y of [17, 25, 33]) { ctx.beginPath(); ctx.moveTo(-6, y - 1); ctx.quadraticCurveTo(11, y + 4, 28, y - 1); ctx.stroke(); }
    // neckline
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    claw(ctx, f, -1, fill, edge);
    ctx.restore();
  },
};
