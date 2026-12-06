import { PALETTES } from '../../../data/colors';
import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Loud shirt with flower print and an open collar; the print is clipped to the body. */
export const hawaiishirt: SkinPart = {
  id: 'hawaiishirt', anchor: 'body', swatch: '#2f9bb5', clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.fillStyle = f.tint?.fill ?? '#2f9bb5'; ctx.fillRect(-42, 0, 84, 43);
    // Yellow shirt: yellow flowers would vanish into the fabric, so white and red.
    const yellow = f.tint?.fill === PALETTES.Gelb.base;
    const [petalA, petalB, heart] = yellow ? ['#fff8ee', '#d94a4a', '#f4c64e'] : ['#fff8ee', '#f4c64e', '#d94a4a'];
    for (const [x, y, c] of [[-22, 10, petalA], [-6, 26, petalB], [20, 14, petalA], [14, 34, petalB], [-26, 34, petalB]] as const) {
      ctx.fillStyle = c;
      for (let k = 0; k < 5; k++) {
        const a = (k * Math.PI * 2) / 5;
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * 3, y + Math.sin(a) * 3, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = heart; ctx.beginPath(); ctx.arc(x, y, 1.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = f.tint?.edge ?? '#16566a'; ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(0, 42); ctx.stroke();
    ctx.fillStyle = f.tint?.fill ?? '#2f9bb5';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(s * 14, 0); ctx.lineTo(s * 8, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
