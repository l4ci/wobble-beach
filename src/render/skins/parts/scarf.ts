import { applyBodyTransform } from '../body-transform';
import { bend, tracePiece, type PieceVertex } from '../swing-bend';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';

/** Swing strength of the tail (medium). */
const STRENGTH = 1;
/** Tail outline: fixed top edge, base joint in its middle, tip joint halfway down; hinge vertices lie on the straight sides at rest. */
const TAIL: readonly PieceVertex[] = [[14, 5, 0], [23, 4, 0], [24, 8.5, 1, true], [25, 13, 2], [16, 14, 2], [15, 9.5, 1, true]];

/** Scarf at the neck: wrapped band across the neck from the body outline on both sides (#2320), with a tail at the back hanging down on the far side that bends at two joints with the movement (#2302). */
export const scarf: SkinPart = {
  id: 'scarf',
  anchor: 'neck', swatch: '#d9475f', swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    ctx.strokeStyle = f.tint?.edge ?? '#8f2a3a';
    const fill = f.tint?.fill ?? '#d9475f';
    ctx.fillStyle = fill;
    // Wrapped band
    const top = edgesAt(f, -2, 24.9), bottom = edgesAt(f, 4, 26.5);
    ctx.beginPath(); ctx.moveTo(top.left, -2); ctx.quadraticCurveTo(0, 5, top.right, -2); ctx.lineTo(bottom.right, 4);
    ctx.quadraticCurveTo(0, 11, bottom.left, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    // Hanging tail at the back (−facing), bent at two joints by the swing
    ctx.save(); ctx.scale(-f.facing, 1);
    tracePiece(ctx, bend(f, [18.5, 4.5], [19.5, 9], STRENGTH, -f.facing as 1 | -1), TAIL);
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // Stripes on the band
    ctx.strokeStyle = f.tint?.edge ?? '#8f2a3a'; ctx.lineWidth = 1;
    for (const x of [-14, -6, 2, 10]) { ctx.beginPath(); ctx.moveTo(x, 1.4 + (x * x) / 130); ctx.lineTo(x, 7.6 + (x * x) / 130); ctx.stroke(); }
    ctx.restore();
  },
};
