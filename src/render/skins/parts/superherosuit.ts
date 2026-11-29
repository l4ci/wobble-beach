import { wrapBand } from '../wrap-band';
import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#2a5bd7', EDGE = '#14306e', TRUNKS = '#e0303d', TRUNKS_EDGE = '#7a1520', GOLD = '#ffd21f', GOLD_EDGE = '#8a6d00';

/** Superheldenanzug: Stoff in Variantenfarbe, rote Hose mit Goldgürtel, Rautenwappen mit Stern auf der Brust. Symmetrisch, kein `facing`; passt zu `herocape`. */
export const superherosuit: SkinPart = {
  id: 'superherosuit', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Anzug
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Kragennaht
    ctx.strokeStyle = edge; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-11, -2); ctx.quadraticCurveTo(0, 5, 11, -2); ctx.stroke();
    // Hose mit Beinausschnitten
    ctx.fillStyle = TRUNKS; ctx.strokeStyle = TRUNKS_EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-42, 31); ctx.lineTo(42, 31); ctx.lineTo(42, 38);
    ctx.quadraticCurveTo(18, 36, 8, 43); ctx.lineTo(-8, 43); ctx.quadraticCurveTo(-18, 36, -42, 38);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Goldgürtel entlang der Silhouette
    ctx.fillStyle = GOLD; ctx.strokeStyle = GOLD_EDGE; ctx.lineWidth = 1;
    wrapBand(ctx, f, 27, 32, 40);
    // Rautenwappen mit Stern
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(13, 12); ctx.lineTo(0, 24); ctx.lineTo(-13, 12); ctx.closePath();
    ctx.fill(); ctx.strokeStyle = TRUNKS_EDGE; ctx.stroke();
    ctx.fillStyle = TRUNKS; ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 === 0 ? 6 : 2.6;
      ctx.lineTo(Math.cos(a) * r, 13.5 + Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  },
};
