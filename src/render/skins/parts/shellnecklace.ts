import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';

const SHELL = '#f4ead2', SHELL_EDGE = '#873f38', CORD = '#603022', SCALLOP = '#ff725a', SCALLOP_EDGE = '#823132';

/** Puka shells along the cord: curve parameter t, rotation. */
const PUKAS: ReadonlyArray<readonly [number, number]> = [
  [0.09, -0.5], [0.215, -0.35], [0.785, 0.35], [0.91, 0.5],
];
const CORD_Y = -1, CORD_SAG = 13;
/** The necklace lies on the chest: only its lower loop sways a little. */
const STRENGTH = 0.5;

/**
 * Shell necklace (#1728): thin brown cord in a flat arc from the body outline on both sides (#2320), strung light puka
 * shells and a larger scallop shell at the lowest point. Symmetric, no `facing`.
 */
export const shellnecklace: SkinPart = {
  id: 'shellnecklace',
  anchor: 'neck', swatch: SHELL, swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Cord
    const e = edgesAt(f, CORD_Y, 25), x0 = e.left + 0.3, x1 = e.right - 0.3;
    const at = (t: number) => ({ x: (1 - t) ** 2 * x0 + t * t * x1, y: (1 - t) ** 2 * CORD_Y + 2 * t * (1 - t) * CORD_SAG + t * t * CORD_Y });
    ctx.strokeStyle = CORD; ctx.lineWidth = 2.4;
    // The cord hinges at its ends and bends to the sag control point; shells ride on it.
    const cord = swingPath(ctx, f, [0, CORD_Y], [0, CORD_SAG], STRENGTH, 1);
    ctx.beginPath(); cord.moveTo(x0, CORD_Y); cord.quadraticCurveTo(0, CORD_SAG, x1, CORD_Y); ctx.stroke();
    // Puka shells
    ctx.fillStyle = SHELL; ctx.strokeStyle = SHELL_EDGE; ctx.lineWidth = 1.2;
    for (const [t, r] of PUKAS) {
      const p = at(t);
      cord.rigid(p.x, p.y, () => { ctx.beginPath(); ctx.ellipse(p.x, p.y, 2.85, 2.65, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    }
    // The scallop hangs at the cord's lowest point, which follows uneven outline sides.
    const sx = at(0.5).x;
    ctx.translate(sx, 0);
    // A wide, ribbed fan stands out from the four pale beads.
    swingPath(ctx, f, [-sx, CORD_Y], [-sx, CORD_SAG], STRENGTH, 1).rigid(0, 6, () => {
      ctx.translate(0, 3); ctx.scale(1, 0.79);
      ctx.fillStyle = SCALLOP; ctx.strokeStyle = SCALLOP_EDGE; ctx.lineWidth = 1.45;
      ctx.beginPath(); ctx.moveTo(0, 13.3);
      ctx.quadraticCurveTo(-4.8, 11, -7.5, 6); ctx.quadraticCurveTo(-9, 2, -4.7, 2);
      ctx.quadraticCurveTo(-2.6, -1.5, 0, 1); ctx.quadraticCurveTo(2.5, -1.5, 5, 2);
      ctx.quadraticCurveTo(9, 2, 7.5, 6); ctx.quadraticCurveTo(5, 11, 0, 13.3);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = SHELL; ctx.lineWidth = 1.2; ctx.beginPath();
      for (const s of [-1, 0, 1]) { ctx.moveTo(s * 4, 3.7); ctx.lineTo(s * 1.6, s ? 9 : 10); }
      ctx.stroke();
    });
    ctx.restore();
  },
};
