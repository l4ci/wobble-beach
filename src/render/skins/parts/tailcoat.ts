import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

const FILL = '#1b1b22', EDGE = '#6a6f80', SATIN = '#3a3c48', TROUSERS = '#4b4e5c', VEST = '#fbfaf6', VEST_EDGE = '#b9bcc4';
/** Swing strength of the tails: heavy cloth, below medium. */
const STRENGTH = 0.7;

/** Tailcoat: cut away at the waist in front, long towards the back with a split swallowtail; white waistcoat with buttons,
 * satin lapels. Directed via `facing`: +x is the facing side. The tails lie on the body because the frame below and
 * beside the silhouette leaves no room for cloth behind it. */
export const tailcoat: SkinPart = {
  id: 'tailcoat', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Trousers below the cutaway
    ctx.fillStyle = TROUSERS; ctx.fillRect(-42, -2, 84, 46);
    ctx.strokeStyle = FILL; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(22, 26); ctx.lineTo(24, 44); ctx.stroke();
    // Jacket: front ends at the waist, back runs into the tails
    ctx.fillStyle = FILL; ctx.strokeStyle = EDGE; ctx.lineWidth = 1.2;
    // Only the tails below the waist bend with the movement (#2302).
    const p = swingPath(ctx, f, [-20, 26], [-20, 36], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 18);
    p.quadraticCurveTo(28, 21, 11, 26); p.lineTo(-6, 27); p.quadraticCurveTo(-9, 35, -4, 43);
    p.lineTo(-42, 44); ctx.closePath(); ctx.fill();
    ctx.beginPath(); p.moveTo(42, 18); p.quadraticCurveTo(28, 21, 11, 26); p.lineTo(-6, 27);
    p.quadraticCurveTo(-9, 35, -4, 43); ctx.stroke();
    // Gap between the two tails
    ctx.fillStyle = TROUSERS;
    ctx.beginPath(); p.moveTo(-25, 44); p.lineTo(-19, 32); p.lineTo(-13, 44); ctx.closePath(); ctx.fill(); ctx.stroke();
    // White waistcoat with buttons
    ctx.fillStyle = VEST; ctx.strokeStyle = VEST_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-13, -2); ctx.lineTo(13, -2); ctx.lineTo(11, 25); ctx.lineTo(0, 30); ctx.lineTo(-11, 25); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = VEST_EDGE;
    for (const y of [12, 19]) for (const x of [-4, 4]) { ctx.beginPath(); ctx.arc(x, y, 1.1, 0, Math.PI * 2); ctx.fill(); }
    // Satin lapels
    ctx.fillStyle = SATIN; ctx.strokeStyle = EDGE; ctx.lineWidth = 1.1;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 13, -2); ctx.lineTo(s * 9, 18); ctx.lineTo(s * 14, 10); ctx.lineTo(s * 20, 7);
      ctx.lineTo(s * 20, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
