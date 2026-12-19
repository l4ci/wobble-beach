import { applyBodyTransform } from '../body-transform';
import type { PartFrame, SkinPart } from '../types';
import { edgesAt } from '../wrap-band';
import { dot, line, paint, polygon } from '../../drawing-primitives';

const NAVY = '#17335e', IVORY = '#fff5ce', PASS = '#18cfbb', RED = '#fc4b53';

export const sailorcollar: SkinPart = {
  id: 'sailorcollar', anchor: 'neck', swatch: NAVY, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round';
    for (const side of [-1, 1]) {
      ctx.save(); ctx.scale(side, 1);
      polygon(ctx, [0, 6, 21, -4, 29, -3, 24, 6, 8, 11], NAVY, '#0f2040', 1.1);
      line(ctx, 6, 7, 25, 0, '#fff', 1.8);
      polygon(ctx, [0, 7, 8, 11, 3, 13], RED, '#901635', 1);
      ctx.restore();
    }
    dot(ctx, 0, 7, 3.6, RED, '#901635', 1.1);
    ctx.restore();
  },
};

/** The two cord ends follow the deformed neck silhouette. */
function cord(ctx: CanvasRenderingContext2D, f: PartFrame, colour: string): void {
  const edges = edgesAt(f, -2, 24.5);
  ctx.beginPath(); ctx.moveTo(edges.left + 0.5, -2); ctx.lineTo(0, 6); ctx.lineTo(edges.right - 0.5, -2);
  ctx.lineJoin = 'round'; ctx.lineWidth = 2.6; ctx.strokeStyle = colour; ctx.stroke();
}

export const sharktooth: SkinPart = {
  id: 'sharktooth', anchor: 'neck', swatch: IVORY,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); cord(ctx, f, '#513429');
    for (const s of [-1, 1]) dot(ctx, s * 9, 3, 2.4, PASS, NAVY, 1);
    polygon(ctx, [-5.7, 4, 5.7, 4, 0, 13.5], IVORY, '#70442a', 1.4);
    ctx.beginPath(); ctx.roundRect(-6, 2, 12, 3.6, 1.5); paint(ctx, '#ebad55', '#70442a', 1.2);
    ctx.restore();
  },
};

export const beachpass: SkinPart = {
  id: 'beachpass', anchor: 'neck', swatch: PASS,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); cord(ctx, f, NAVY); ctx.scale(f.facing, 1);
    ctx.translate(0, 8); ctx.rotate(-0.15);
    ctx.beginPath(); ctx.roundRect(-8, -4.6, 16, 9.2, 1.5); paint(ctx, PASS, NAVY, 1.3);
    dot(ctx, -3.7, 0, 2.5, '#fff1aa');
    line(ctx, 0.2, -1.4, 5.5, -1.4, NAVY, 1.3); line(ctx, 0.2, 1.2, 3, 1.2, NAVY, 1.3);
    ctx.restore();
  },
};
