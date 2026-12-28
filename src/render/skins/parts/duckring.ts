import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const RING = '#3cc4c0', RING_EDGE = '#14706f', DUCK = '#ffd23c', DUCK_EDGE = '#9a6a00', BEAK = '#f47b20';

/** Swim ring with a rubber duck that rides on its back half and looks outwards, so beards and the tail of a scarf leave its head free. The ring follows the wobbling edges like the plain one. */
export const duckring: SkinPart = {
  id: 'duckring', anchor: 'body', swatch: RING,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    const e = f.bodyEdgesAt?.(21) ?? { left: -24, right: 24 };
    const l = e.left - 6, w = e.right + 6 - l;
    ctx.lineJoin = ctx.lineCap = 'round'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(l, 14, w, 17, 8.5);
    ctx.fillStyle = RING; ctx.fill();
    // White dots all around the ring
    ctx.save(); ctx.clip(); ctx.fillStyle = '#f4fffd';
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(l + w * (i + 0.5) / 6, i % 2 ? 26 : 20, 2.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    ctx.strokeStyle = RING_EDGE; ctx.beginPath(); ctx.roundRect(l, 14, w, 17, 8.5); ctx.stroke();

    ctx.translate(f.facing > 0 ? e.left + 4 : e.right - 4, 6); ctx.scale(-f.facing * 0.9, 0.9);
    ctx.strokeStyle = DUCK_EDGE; ctx.lineWidth = 1.3;
    // Beak behind the round head, then body with the tail up, head and wing
    ctx.fillStyle = BEAK; ctx.beginPath(); ctx.ellipse(12.5, -3, 4.2, 2, 0.1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = DUCK; ctx.beginPath(); ctx.moveTo(-14, 2);
    ctx.quadraticCurveTo(-9, 6, -4, 4); ctx.quadraticCurveTo(6, 1, 11, 6);
    ctx.quadraticCurveTo(13, 17, 0, 17); ctx.quadraticCurveTo(-13, 17, -14, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(4.5, -3.5, 6.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-7, 8); ctx.quadraticCurveTo(-3, 14, 3, 9); ctx.stroke();
    // No outline between head and body
    ctx.beginPath(); ctx.ellipse(3.6, 2.6, 4.4, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#23222a'; ctx.beginPath(); ctx.arc(6.6, -5, 1.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
