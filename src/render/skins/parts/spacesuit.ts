import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Astronaut torso: the shared pass clips the fill at the deformed body path. Symmetric, no `facing`. */
export const spacesuit: SkinPart = {
  id: 'spacesuit', anchor: 'body', swatch: '#f1f3f7', clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.fillStyle = f.tint?.fill ?? '#f1f3f7'; ctx.strokeStyle = f.tint?.edge ?? '#5d6778';
    ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.rect(-40, -2, 80, 44); ctx.fill();
    // Neck ring and waist seam.
    ctx.beginPath(); ctx.moveTo(-40, -1); ctx.lineTo(40, -1); ctx.moveTo(-40, 26); ctx.lineTo(40, 26); ctx.stroke();
    // Chest control panel.
    ctx.fillStyle = '#3a4252';
    ctx.beginPath(); ctx.roundRect(-11, 5, 22, 14, 2); ctx.fill(); ctx.stroke();
    const leds = ['#ff5a4d', '#ffd23f', '#4de08a'];
    leds.forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(-6 + i * 6, 10, 1.6, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillStyle = '#9aa5b8'; ctx.fillRect(-7, 14, 14, 2);
    // Shoulder patches.
    for (const side of [-1, 1]) {
      ctx.fillStyle = side < 0 ? '#e5484d' : '#2f6fdd';
      ctx.beginPath(); ctx.arc(side * 25, 8, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
