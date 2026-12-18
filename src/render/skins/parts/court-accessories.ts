import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { edgesAt } from '../wrap-band';
import { beginHat } from './hat';
import { dot, paint, polygon } from '../../drawing-primitives';

const NAVY = '#122854', CORAL = '#ff425d', RED = '#eb3046';

export const rallyband: SkinPart = {
  id: 'rallyband', anchor: 'head-top', swatch: CORAL,
  draw(ctx, f) {
    beginHat(ctx, f, true);
    ctx.beginPath(); ctx.moveTo(-22, 4); ctx.quadraticCurveTo(0, -2, 22, 4);
    ctx.lineTo(22, 11); ctx.quadraticCurveTo(0, 5, -22, 11); ctx.closePath();
    paint(ctx, CORAL, NAVY);
    ctx.beginPath(); ctx.moveTo(-21, 7.5); ctx.quadraticCurveTo(0, 1.5, 21, 7.5);
    ctx.lineWidth = 2; ctx.strokeStyle = '#fffbe7'; ctx.stroke();
    polygon(ctx, [-15, 7, -10, 1, -5, 6, -10, 11], '#37eed9', NAVY, 1.3);
    ctx.restore();
  },
};

/** A short striped cord with a red whistle and a brass mouthpiece. */
export const signalwhistle: SkinPart = {
  id: 'signalwhistle', anchor: 'neck', swatch: RED,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round';
    const edges = edgesAt(f, -1, 25);
    ctx.beginPath(); ctx.moveTo(edges.left, -1); ctx.lineTo(0, 7); ctx.lineTo(edges.right, -1);
    ctx.strokeStyle = NAVY; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = '#fffbe7'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.scale(f.facing, 1);
    polygon(ctx, [0, 7, 9, 4, 10, 8, 0, 11], '#ffca38', NAVY, 1.3);
    dot(ctx, -2, 8, 5.3, RED, NAVY, 1.4);
    dot(ctx, -2, 8, 2, '#fffbe7');
    ctx.restore();
  },
};
