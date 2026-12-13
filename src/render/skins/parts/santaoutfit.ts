import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Colours of a belted coat: body fill and edge (tint defaults), and the trim of placket, hem and collar. */
interface CoatColors { fill: string; edge: string; trim: string }

/** Belted coat with placket, hem and collar in the trim colour; santa and elf outfits differ only in colour. */
export function coatOutfit(id: string, c: CoatColors): SkinPart {
  return {
    id, anchor: 'body', swatch: c.fill, clipToBody: true,
    draw(ctx, f) {
      ctx.save(); applyBodyTransform(ctx, f);
      ctx.fillStyle = f.tint?.fill ?? c.fill; ctx.strokeStyle = f.tint?.edge ?? c.edge; ctx.lineWidth = 1.2;
      // Low neckline keeps the real face clear on every silhouette.
      ctx.beginPath(); ctx.rect(-40, -2, 80, 45); ctx.fill();
      ctx.fillStyle = c.trim;
      ctx.beginPath(); ctx.rect(-3, -2, 6, 44); ctx.rect(-40, 37, 80, 6); ctx.fill();
      ctx.fillStyle = '#29252b'; ctx.fillRect(-40, 27, 80, 6);
      ctx.fillStyle = '#efc34e'; ctx.strokeStyle = '#8c641b';
      ctx.beginPath(); ctx.roundRect(-6, 26, 12, 8, 1); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#29252b'; ctx.fillRect(-3, 28, 6, 4);
      ctx.fillStyle = c.trim;
      ctx.beginPath(); ctx.moveTo(-24, -2); ctx.lineTo(0, 5); ctx.lineTo(24, -2); ctx.lineTo(16, 8); ctx.lineTo(0, 2); ctx.lineTo(-16, 8); ctx.closePath(); ctx.fill();
      ctx.restore();
    },
  };
}

export const santaoutfit: SkinPart = coatOutfit('santaoutfit', { fill: '#dc3545', edge: '#942331', trim: '#fff8ee' });
