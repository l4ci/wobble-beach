import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Piratengürtel an der Taille: breite Schärpe (Variantenfarbe), darüber ein Ledergurt mit großer, mittiger Schnalle. Symmetrisch, braucht kein `facing`. */
export const piratebelt: SkinPart = {
  id: 'piratebelt',
  anchor: 'body',
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
    // Schärpe
    ctx.fillStyle = f.tint?.fill ?? '#d63a3a'; ctx.strokeStyle = f.tint?.edge ?? '#7a1414';
    ctx.beginPath(); ctx.rect(-23, -2, 46, 13); ctx.fill(); ctx.stroke();
    // Ledergurt
    ctx.fillStyle = '#5a3a1c'; ctx.strokeStyle = '#2b1a0a';
    ctx.beginPath(); ctx.rect(-23, 2, 46, 5); ctx.fill(); ctx.stroke();
    // Schnalle
    ctx.fillStyle = '#f2c230'; ctx.strokeStyle = '#8a6200';
    ctx.beginPath(); ctx.rect(-8, -3, 16, 14); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#5a3a1c';
    ctx.beginPath(); ctx.rect(-4, 1, 8, 6); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
