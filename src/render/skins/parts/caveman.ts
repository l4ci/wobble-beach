import { applyBeardFrame } from '../beard-frame';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const HAIR = '#5a3a26', EDGE = '#2a180d', STRAND = '#8a6040', BONE = '#fbf3df', BONE_EDGE = '#8f7d5a';

type Ctx = CanvasRenderingContext2D;

/** Bone with two knobs at each end, lying along x. */
function bone(ctx: Ctx, half: number): void {
  ctx.beginPath(); ctx.moveTo(-half, -2.4); ctx.lineTo(half, -2.4); ctx.arc(half + 1.5, -3.6, 3.7, Math.PI, 0.6); ctx.arc(half + 1.5, 3.6, 3.7, -0.6, Math.PI);
  ctx.lineTo(-half, 2.4); ctx.arc(-half - 1.5, 3.6, 3.7, 0, Math.PI + 0.6); ctx.arc(-half - 1.5, -3.6, 3.7, Math.PI - 0.6, 0); ctx.closePath(); fillStroke(ctx, BONE, BONE_EDGE);
}

/** Tousled dark hair, tied up in a tuft with a bone through it (+x = front). */
export const bonehair: SkinPart = {
  id: 'bonehair', anchor: 'hair', swatch: HAIR,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.6);
    // tuft above the bone
    ctx.beginPath(); ctx.moveTo(-7, -5); ctx.quadraticCurveTo(-17, -16, -15, -24); ctx.lineTo(-7, -19); ctx.lineTo(-3, -29); ctx.lineTo(3, -20); ctx.lineTo(12, -26); ctx.quadraticCurveTo(12, -14, 8, -5); ctx.closePath(); fillStroke(ctx, HAIR, EDGE);
    ctx.beginPath(); ctx.moveTo(-25, 24); ctx.lineTo(-31, 18); ctx.lineTo(-28, 15); ctx.lineTo(-33, 7); ctx.quadraticCurveTo(-25, -9, 0, -9); ctx.quadraticCurveTo(23, -9, 30, 7);
    ctx.lineTo(26, 6); ctx.lineTo(24, 11); ctx.lineTo(17, 3.5); ctx.lineTo(11, 6.5); ctx.lineTo(5, 2.5); ctx.lineTo(-2, 6); ctx.lineTo(-8, 3.5); ctx.lineTo(-14, 10); ctx.lineTo(-17, 8); ctx.lineTo(-19, 17); ctx.lineTo(-22, 15); ctx.closePath(); fillStroke(ctx, HAIR, EDGE);
    ctx.strokeStyle = STRAND; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-18, -1); ctx.quadraticCurveTo(-25, 4, -26, 11); ctx.moveTo(-6, -4); ctx.lineTo(-9, 0); ctx.moveTo(11, -3); ctx.lineTo(14, 0); ctx.moveTo(-3, -13); ctx.lineTo(-5, -19); ctx.moveTo(4, -12); ctx.lineTo(6, -17); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.save(); ctx.translate(0, -8); ctx.rotate(-0.14); bone(ctx, 17); ctx.restore();
    ctx.restore();
  },
};

/** Swing strength of the lower beard. */
const STRENGTH = 0.5;

/** Wild jagged beard from ear to ear. The mouth stays free. */
export const cavebeard: SkinPart = {
  id: 'cavebeard', anchor: 'mouth', swatch: HAIR, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBeardFrame(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 1.4;
    const p = swingPath(ctx, f, [0, 16], [0, 28], STRENGTH, f.facing);
    ctx.beginPath(); p.moveTo(-25, -10); p.lineTo(-30, -2); p.lineTo(-26, 1); p.lineTo(-29, 8); p.lineTo(-25, 10); p.lineTo(-27, 19); p.lineTo(-20, 18); p.lineTo(-20, 28); p.lineTo(-13, 25); p.lineTo(-9, 35); p.lineTo(-3, 28);
    p.lineTo(2, 37); p.lineTo(7, 28); p.lineTo(13, 33); p.lineTo(15, 24); p.lineTo(22, 25); p.lineTo(21, 16); p.lineTo(28, 15); p.lineTo(25, 8); p.lineTo(28, 5); p.lineTo(24, 1); p.lineTo(27, -3); p.lineTo(23, -9);
    ctx.lineTo(18, 1); ctx.quadraticCurveTo(15, 12.5, 0, 12.5); ctx.quadraticCurveTo(-15, 12.5, -18, 1); ctx.closePath(); fillStroke(ctx, HAIR, EDGE);
    ctx.strokeStyle = STRAND; ctx.lineWidth = 1.5; ctx.beginPath(); p.moveTo(-19, 9); p.lineTo(-20, 14); p.moveTo(-12, 16); p.lineTo(-13, 21); p.moveTo(-3, 18); p.lineTo(-3, 23); p.moveTo(6, 18); p.lineTo(7, 23); p.moveTo(15, 14); p.lineTo(17, 19); ctx.stroke();
    ctx.restore();
  },
};
