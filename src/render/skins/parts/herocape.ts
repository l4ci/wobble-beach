import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Superhero cape: flowing sheet behind the body (may exceed the collision circle), clasps at the chest. */
export const herocape: SkinPart = {
  id: 'herocape', anchor: 'body', swatch: '#d62f3f',
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.5;
    ctx.fillStyle = f.tint?.fill ?? '#d62f3f'; ctx.strokeStyle = f.tint?.edge ?? '#6e1020';
    ctx.beginPath(); ctx.moveTo(-15, -8); ctx.quadraticCurveTo(-30, 8, -42, 40);
    ctx.quadraticCurveTo(-28, 36, -14, 42); ctx.quadraticCurveTo(0, 36, 14, 42);
    ctx.quadraticCurveTo(28, 36, 42, 40); ctx.quadraticCurveTo(30, 8, 15, -8);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    // Two gold clasps joined by a chain; deliberately not bow-shaped, so it never reads as the bowtie neck part.
    ctx.strokeStyle = '#8a6d00'; ctx.fillStyle = '#f4c64e'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-13, 3); ctx.quadraticCurveTo(0, 8, 13, 3); ctx.stroke();
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 14, 2, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  },
};
