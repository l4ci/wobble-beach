import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { dot } from '../../drawing-primitives';

const SKIN = '#7fdc5a', EDGE = '#2c6b22', GLOBE = '#e6ff7a', SILVER = '#d3dcec', SHADE = '#a3b0ca', LIGHT = '#ffffff', INK = '#39435e', CORE = '#a85bff';
/** Swing strength of the thin stalks. */
const STALK = 0.9;

/** Two thin green stalks that part at the crown and curl outward, each with a pale green ball. No cap, unlike the robot. */
export const alienantennae: SkinPart = {
  id: 'alienantennae', anchor: 'head-top', swatch: SKIN, swing: STALK,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.7);
    for (const [s, x, y] of [[-1, -25, -27], [1, 27, -25]] as const) {
      const p = swingPath(ctx, f, [s * 7, -8], [s * 14, -24], STALK, f.facing);
      for (const [ink, width] of [[EDGE, 5.4], [SKIN, 2.4]] as const) {
        ctx.beginPath(); p.moveTo(s * 7, -1); p.bezierCurveTo(s * 5, -22, s * 11, -36, x, y); ctx.strokeStyle = ink; ctx.lineWidth = width; ctx.stroke();
      }
      p.rigid(x, y, () => { dot(ctx, x, y, 6.2, GLOBE, EDGE, 1.8); dot(ctx, x - 1.8, y - 2, 1.7, LIGHT); });
      ctx.beginPath(); ctx.ellipse(s * 7.5, -2.5, 5.6, 3.2, s * 0.3, 0, Math.PI * 2); ctx.lineWidth = 1.6; fillStroke(ctx, SKIN, EDGE);
    }
    ctx.restore();
  },
};

/** Shiny silver suit: a stand-up collar in alien green, a zip to one side, a violet core in a ring and a green belt (+x = front). */
export const aliensuit: SkinPart = {
  id: 'aliensuit', anchor: 'body', swatch: SILVER, clipToBody: true,
  draw(ctx, f) {
    beginBody(ctx, f);
    ctx.fillStyle = SILVER; ctx.fillRect(-42, -2, 84, 46);
    // broad bands of shine
    ctx.fillStyle = LIGHT; ctx.beginPath(); ctx.moveTo(-26, 44); ctx.lineTo(-10, -4); ctx.lineTo(-2, -4); ctx.lineTo(-18, 44); ctx.closePath(); ctx.fill();
    ctx.fillStyle = SHADE; ctx.beginPath(); ctx.moveTo(-42, 44); ctx.quadraticCurveTo(-23, 22, -29, -4); ctx.lineTo(-42, -4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(42, 44); ctx.quadraticCurveTo(26, 26, 29, -4); ctx.lineTo(42, -4); ctx.closePath(); ctx.fill();
    // belt
    ctx.beginPath(); ctx.moveTo(-42, 26); ctx.quadraticCurveTo(0, 32, 42, 26); ctx.lineTo(42, 32); ctx.quadraticCurveTo(0, 38, -42, 32); ctx.closePath(); ctx.lineWidth = 1.5; fillStroke(ctx, SKIN, EDGE);
    dot(ctx, 5, 32, 4.4, GLOBE, EDGE, 1.5);
    // core in a ring
    ctx.beginPath(); ctx.ellipse(5, 16, 10.5, 3.6, -0.35, 0, Math.PI * 2); ctx.strokeStyle = INK; ctx.lineWidth = 3.4; ctx.stroke(); ctx.strokeStyle = GLOBE; ctx.lineWidth = 1.5; ctx.stroke();
    dot(ctx, 5, 16, 5.4, CORE, INK, 1.4); dot(ctx, 3.4, 14.2, 1.5, LIGHT);
    // collar
    ctx.beginPath(); ctx.moveTo(-42, -6); ctx.lineTo(-42, -1); ctx.quadraticCurveTo(-8, 3, 5, 9); ctx.quadraticCurveTo(16, 3, 42, -1); ctx.lineTo(42, -6); ctx.closePath(); ctx.lineWidth = 1.5; fillStroke(ctx, SKIN, EDGE);
    ctx.restore();
  },
};
