import type { SkinPart } from '../types';
import { applyBeardFrame } from '../beard-frame';

const FOAM = '#ffffff', EDGE = '#6fa9c9', SHADE = '#cfe9f5';
/** Foam puffs [x, y, radius] from the back cheek under the chin to the front cheek; short, so the chest stays free for the body slot. */
const PUFFS = [
  [-19, 4.5, 3.6], [-19, 10.5, 5], [-13, 17, 5.4], [-5, 20, 5.4], [4, 20, 5.4], [13, 17, 5.4], [19, 10.5, 5], [19.5, 4.5, 3.6],
  [-8, 23, 4], [0, 24.5, 5], [8, 23, 4],
] as const;

/** Beard of bath foam: round puffs and soap bubbles instead of hair. It ends below the mouth, so every expression stays free. */
export const foambeard: SkinPart = {
  id: 'foambeard', anchor: 'mouth', swatch: FOAM,
  draw(ctx, f) {
    ctx.save(); applyBeardFrame(ctx, f);
    const dots = (list: readonly (readonly [number, number, number])[], grow: number) => {
      ctx.beginPath();
      for (const [x, y, r] of list) { ctx.moveTo(x + r + grow, y); ctx.arc(x, y, r + grow, 0, Math.PI * 2); }
      ctx.fill();
    };
    // One outline around the whole heap: the larger dots first, the foam on top.
    ctx.fillStyle = EDGE; dots(PUFFS, 1.3);
    ctx.fillStyle = FOAM; dots(PUFFS, 0);
    ctx.strokeStyle = SHADE; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    for (const [x, y, r] of PUFFS) { ctx.beginPath(); ctx.arc(x, y, r - 1.6, 0.35, 1.75); ctx.stroke(); }
    // Soap bubbles in the foam and one that has just left it.
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1;
    for (const [x, y, r] of [[-12, 19, 2.4], [7, 20, 2.8], [-22, 15, 2], [15, 24, 1.8]] as const) {
      ctx.fillStyle = '#e4f6ff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = FOAM; ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },
};
