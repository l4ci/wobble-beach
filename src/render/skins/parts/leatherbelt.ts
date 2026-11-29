import { wrapBand } from '../wrap-band';
import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Ledergürtel an der Taille mit schlichter, mittiger Schnalle. Symmetrisch, braucht kein `facing`. */
export const leatherbelt: SkinPart = {
  id: 'leatherbelt',
  anchor: 'body', swatch: '#c58b4a',
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
    ctx.fillStyle = f.tint?.fill ?? '#c58b4a'; ctx.strokeStyle = f.tint?.edge ?? '#5a3a1c';
    wrapBand(ctx, f, 0, 8, 24);
    ctx.fillStyle = '#d9dde3'; ctx.strokeStyle = '#6b7280';
    ctx.beginPath(); ctx.rect(-6, -1, 12, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = f.tint?.fill ?? '#c58b4a';
    ctx.beginPath(); ctx.rect(-3, 2, 6, 4); ctx.fill();
    ctx.restore();
  },
};
