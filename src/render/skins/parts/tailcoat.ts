import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#1b1b22', EDGE = '#6a6f80', SATIN = '#3a3c48', TROUSERS = '#4b4e5c', VEST = '#fbfaf6', VEST_EDGE = '#b9bcc4';

/** Tailcoat: cut away at the waist in front, long towards the back with a split swallowtail; white waistcoat with buttons,
 * satin lapels. Directed via `facing`: +x is the facing side. The tails lie on the body because the frame below and
 * beside the silhouette leaves no room for cloth behind it. */
export const tailcoat: SkinPart = {
  id: 'tailcoat', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Trousers below the cutaway
    ctx.fillStyle = TROUSERS; ctx.fillRect(-42, -2, 84, 46);
    ctx.strokeStyle = FILL; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(22, 26); ctx.lineTo(24, 44); ctx.stroke();
    // Jacket: front ends at the waist, back runs into the tails
    ctx.fillStyle = FILL; ctx.strokeStyle = EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 18);
    ctx.quadraticCurveTo(28, 21, 11, 26); ctx.lineTo(-6, 27); ctx.quadraticCurveTo(-9, 35, -4, 43);
    ctx.lineTo(-42, 44); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(42, 18); ctx.quadraticCurveTo(28, 21, 11, 26); ctx.lineTo(-6, 27);
    ctx.quadraticCurveTo(-9, 35, -4, 43); ctx.stroke();
    // Gap between the two tails
    ctx.fillStyle = TROUSERS;
    ctx.beginPath(); ctx.moveTo(-25, 44); ctx.lineTo(-19, 32); ctx.lineTo(-13, 44); ctx.closePath(); ctx.fill(); ctx.stroke();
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
