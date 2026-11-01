import type { SkinPart } from '../types';

const BEADS: ReadonlyArray<readonly [number, number, string]> = [
  [-22, 2, '#ffd21f'], [-12, 7, '#ff6b8a'], [0, 9, '#ffffff'], [12, 7, '#ffd21f'], [22, 2, '#ff6b8a'],
];

/** Blumenkette an der Taille, fünf Blüten auf flachem Bogen. Mit Variantenfarbe sind alle Blüten einfarbig. */
export const lei: SkinPart = {
  id: 'lei',
  anchor: 'waist',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.strokeStyle = f.tint?.edge ?? f.palette.line; ctx.lineWidth = 1.2;
    for (const [x, y, c] of BEADS) {
      ctx.fillStyle = f.tint?.fill ?? c; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
