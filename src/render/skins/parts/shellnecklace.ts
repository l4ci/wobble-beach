import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';

const SHELL = '#f4ead2', SHELL_EDGE = '#9c8660', CORD = '#6b4423', SCALLOP = '#f2a47e', SCALLOP_EDGE = '#a4553a';

/** Puka shells along the cord: curve parameter t, rotation. */
const PUKAS: ReadonlyArray<readonly [number, number]> = [
  [0.09, -0.5], [0.205, -0.35], [0.32, -0.2], [0.68, 0.2], [0.795, 0.35], [0.91, 0.5],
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
    ctx.strokeStyle = CORD; ctx.lineWidth = 1.2;
    // The cord hinges at its ends and bends to the sag control point; shells ride on it.
    const cord = swingPath(ctx, f, [0, CORD_Y], [0, CORD_SAG], STRENGTH, 1);
    ctx.beginPath(); cord.moveTo(x0, CORD_Y); cord.quadraticCurveTo(0, CORD_SAG, x1, CORD_Y); ctx.stroke();
    // Puka shells
    ctx.fillStyle = SHELL; ctx.strokeStyle = SHELL_EDGE; ctx.lineWidth = 0.9;
    for (const [t, r] of PUKAS) {
      const p = at(t);
      cord.rigid(p.x, p.y, () => { ctx.beginPath(); ctx.ellipse(p.x, p.y, 2.6, 2, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    }
    // The scallop hangs at the cord's lowest point, which follows uneven outline sides.
    const sx = at(0.5).x;
    ctx.translate(sx, 0);
    // Scallop shell in the middle: fan with ribs and a small hinge
    ctx.fillStyle = SCALLOP; ctx.strokeStyle = SCALLOP_EDGE; ctx.lineWidth = 1;
    swingPath(ctx, f, [-sx, CORD_Y], [-sx, CORD_SAG], STRENGTH, 1).rigid(0, 6, () => {
      ctx.beginPath(); ctx.moveTo(-2, 5.5); ctx.lineTo(2, 5.5); ctx.lineTo(1.5, 7); ctx.lineTo(-1.5, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 6.5);
      ctx.lineTo(-5, 9.5); ctx.quadraticCurveTo(-5.5, 12.5, -3, 13); ctx.quadraticCurveTo(0, 14, 3, 13);
      ctx.quadraticCurveTo(5.5, 12.5, 5, 9.5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(0, 7); ctx.lineTo(-2.6, 12.7); ctx.moveTo(0, 7); ctx.lineTo(0, 13.3); ctx.moveTo(0, 7); ctx.lineTo(2.6, 12.7); ctx.stroke();
    });
    ctx.restore();
  },
};
