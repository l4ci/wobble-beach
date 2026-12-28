import { beginBody } from '../body-transform';
import { LIMB_SWING, swingPath } from '../swing';
import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';
import { tubes, webbedFoot } from './thin-limbs';

const FILL = '#5cb34a', EDGE = '#265a1c', BELLY = '#d8eb9c', BELLY_EDGE = '#93b04e', SPOT = '#3f8a32';

/** Back spots: [x, y, radius], all behind the belly. */
const SPOTS = [[-26, 10, 4.2], [-15, 4, 2.8], [-33, 24, 3.4], [-20, 20, 2.6], [-28, 36, 2.8]] as const;

/** Arm with three round finger pads; `s` is the side (-1 near, at the back; 1 far, in front). */
function frogArm(ctx: CanvasRenderingContext2D, f: PartFrame, s: 1 | -1, fill: string, edge: string): void {
  const x = s * 34.5;
  tubes(ctx, [[5.5, s * 23, 6, s * 31.5, 8, x - s, 15], [2.6, x, 14, x - s * 4.5, 20], [2.6, x, 14, x + s * 0.5, 21.5], [2.6, x, 14, x + s * 4, 18.5]],
    fill, edge, [[x - s * 4.5, 20, 2.1], [x + s * 0.5, 21.5, 2.1], [x + s * 4, 18.5, 2.1]], swingPath(ctx, f, [s * 23, 6], [s * 33, 13], LIMB_SWING, f.facing));
}

/**
 * Frog costume: green suit with a pale yellow-green belly toward the facing side (`facing`, +x = front) and darker spots on
 * the back. Folded hind legs with webbed feet stand off at the bottom, the arms end in three round finger pads each.
 * The neckline stays below the face.
 */
export const frogbody: SkinPart = {
  id: 'frogbody', anchor: 'body', swatch: FILL, clipToBody: true, swing: LIMB_SWING,
  drawBehind(ctx, f) {
    beginBody(ctx, f); frogArm(ctx, f, 1, f.tint?.fill ?? FILL, f.tint?.edge ?? EDGE); ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // spots on the back
    ctx.fillStyle = SPOT;
    for (const [x, y, r] of SPOTS) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    // light belly, offset toward the facing side
    ctx.beginPath(); ctx.ellipse(11, 25, 21, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = BELLY; ctx.strokeStyle = BELLY_EDGE; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    // neckline
    ctx.strokeStyle = edge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginBody(ctx, f);
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(s * 27, 31, 11, 7, s * -0.65, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
      webbedFoot(ctx, s * 29, fill, edge);
    }
    frogArm(ctx, f, -1, fill, edge);
    ctx.restore();
  },
};
