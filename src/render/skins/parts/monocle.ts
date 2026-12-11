import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { frontEyeCenter } from '../face';

/** Light chain at the face side: a low swing keeps it off the eye. */
const STRENGTH = 0.6;
const RIM = '#d9a400', RIM_EDGE = '#7a5a00', GLINT = '#ffffff';

/** Monocle at the eye-line anchor; one lens over the front eye, metal rim in the variant colour, small chain hanging down. Always sits on the facing side via `PartFrame.facing`. */
export const monocle: SkinPart = {
  id: 'monocle',
  anchor: 'eye-line', swatch: RIM, swing: STRENGTH,
  draw(ctx, f) {
    const rim = f.tint?.fill ?? RIM, edge = f.tint?.edge ?? RIM_EDGE;
    const center = f.frontEye ?? frontEyeCenter();
    // Lowered sleepy eyes need a smaller rim to stay inside the eyewear frame.
    const radius = center.y > 0 ? 5.7 : 6.5;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.translate(center.x, center.y);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // Clear glass leaves the selected eye and its expression visible under the rim.
    ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.strokeStyle = rim; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, radius + 0.9, 0, Math.PI * 2);
    ctx.strokeStyle = edge; ctx.lineWidth = 0.6; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-3, -3); ctx.lineTo(0, -3.5);
    ctx.strokeStyle = GLINT; ctx.lineWidth = 1.2; ctx.stroke();
    // The lens stays on the eye; the chain swings from its rim.
    const top = radius * 0.7, bottom = 7.5 - center.y;
    const p = swingPath(ctx, f, [top, top], [radius + 2, (top + bottom) / 2], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(radius * 0.7, radius * 0.7); p.quadraticCurveTo(radius + 3, 7.5 - center.y, radius + 1, 7.5 - center.y);
    ctx.strokeStyle = rim; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  },
};
