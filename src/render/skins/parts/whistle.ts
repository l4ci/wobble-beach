import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';

/** Referee whistle on a lanyard: V-shaped lanyard (variant colour) from the body outline on both sides (#2320), silver whistle with mouthpiece, directed via `facing` (mouthpiece points forward). */
/** A light whistle, but the V lanyard is short: a bit under medium, so its upper side does not lift flat. */
const STRENGTH = 0.8;

/** Lanyard hinges at the neck (y −3) and bends to the knot (y 8); the whistle rides on the knot. */
const J1 = [0, -3] as const, J2 = [0, 8] as const;

export const whistle: SkinPart = {
  id: 'whistle',
  anchor: 'neck', swatch: '#2a2d3a', swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // The round cap ends inside the 2.6 px body outline.
    const e = edgesAt(f, -3, 24.6);
    const cord = swingPath(ctx, f, J1, J2, STRENGTH, 1);
    ctx.beginPath(); cord.moveTo(e.left + 0.5, -3); cord.lineTo(0, 8); cord.lineTo(e.right - 0.5, -3);
    ctx.strokeStyle = f.tint?.edge ?? '#1b1b22'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.strokeStyle = f.tint?.fill ?? '#2a2d3a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.scale(f.facing, 1);
    ctx.strokeStyle = '#667587'; ctx.fillStyle = '#dce3ec'; ctx.lineWidth = 1.2;
    swingPath(ctx, f, J1, J2, STRENGTH, f.facing as 1 | -1).rigid(0, 8, () => {
      ctx.beginPath(); ctx.rect(-1, 7.5, 9, 3.6); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(-1, 9.3, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#667587'; ctx.beginPath(); ctx.arc(-1, 9.3, 1.1, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  },
};
