import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

const FILL = '#2f3340', EDGE = '#111318', METAL = '#dce3ec', METAL_EDGE = '#667587';
/** A stiff rubber tube whose ends sit far to the sides: under medium, so the ear tubes do not lift far toward the neck. */
const STRENGTH = 0.7;

/** Stethoscope around the neck: tube (variant colour), ear tubes at the back, chest piece on the facing side (via `facing`). */
export const stethoscope: SkinPart = {
  id: 'stethoscope',
  anchor: 'neck', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.scale(f.facing, 1);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // Tube: around the neck, to the chest piece at the front
    // The tube hinges at the neck (y −5) and bends down to its ends (y 7); ear tubes and chest piece ride on them.
    const tube = swingPath(ctx, f, [0, -5], [0, 7], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath();
    tube.moveTo(-9, 7); tube.quadraticCurveTo(-19, 5, -22, -5);
    tube.moveTo(22, -5); tube.quadraticCurveTo(19, 5, 12, 7);
    ctx.strokeStyle = f.tint?.edge ?? EDGE; ctx.lineWidth = 3.6; ctx.stroke();
    ctx.strokeStyle = f.tint?.fill ?? FILL; ctx.lineWidth = 2.2; ctx.stroke();
    // Ear tubes with earpieces
    ctx.strokeStyle = METAL_EDGE; ctx.lineWidth = 1.6;
    ctx.beginPath(); tube.moveTo(-9, 7); tube.lineTo(-13, 10); tube.moveTo(-9, 7); tube.lineTo(-5, 10); ctx.stroke();
    ctx.fillStyle = EDGE;
    for (const x of [-13, -5]) tube.rigid(x, 10, () => { ctx.beginPath(); ctx.arc(x, 10, 1.5, 0, Math.PI * 2); ctx.fill(); });
    // Chest piece
    ctx.fillStyle = METAL; ctx.strokeStyle = METAL_EDGE; ctx.lineWidth = 1.2;
    tube.rigid(12, 7, () => {
      ctx.beginPath(); ctx.arc(11, 9.5, 3.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = METAL_EDGE; ctx.beginPath(); ctx.arc(11, 9.5, 1.4, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  },
};
