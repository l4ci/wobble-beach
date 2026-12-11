import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

/** Swing strength of the cape: wide cloth that would otherwise lift its far edge like a wing, so below medium. */
const STRENGTH = 0.8;

/** Superhero cape: flowing sheet behind the body (may exceed the collision circle), clasps at the chest. */
export const herocape: SkinPart = {
  id: 'herocape', anchor: 'body', swatch: '#d62f3f', swing: STRENGTH,
  drawBehind(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.5;
    ctx.fillStyle = f.tint?.fill ?? '#d62f3f'; ctx.strokeStyle = f.tint?.edge ?? '#6e1020';
    // The sheet bends away from the movement from its shoulder line (#2302).
    const p = swingPath(ctx, f, [0, -8], [0, 34], STRENGTH, 1);
    ctx.beginPath(); p.moveTo(-15, -8); p.quadraticCurveTo(-30, 8, -42, 40);
    p.quadraticCurveTo(-28, 36, -14, 42); p.quadraticCurveTo(0, 36, 14, 42);
    p.quadraticCurveTo(28, 36, 42, 40); p.quadraticCurveTo(30, 8, 15, -8);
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
