import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#f4c64e', EDGE = '#8a6015', BEADS = ['#2c4fa8', '#c0392b', '#2bb5a8'] as const;

/** Punkt auf einer quadratischen Kurve von (−x, y0) über (0, c) nach (x, y0). */
const onArc = (x: number, y0: number, c: number, t: number): [number, number] =>
  [(2 * t - 1) * x, (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * c + t * t * y0];

/** Breiter ägyptischer Halskragen (Usech) als Goldsichel mit einer Reihe farbiger Steine; symmetrisch. */
export const goldcollar: SkinPart = {
  id: 'goldcollar',
  anchor: 'neck', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Sichel
    ctx.beginPath(); ctx.moveTo(-17, -3); ctx.quadraticCurveTo(0, 9, 17, -3); ctx.lineTo(28, 1);
    ctx.quadraticCurveTo(0, 24, -28, 1); ctx.closePath();
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.3; ctx.fill(); ctx.stroke();
    // Zierlinie am Außenrand
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-25.5, 0); ctx.quadraticCurveTo(0, 20.5, 25.5, 0); ctx.stroke();
    // Steinreihe
    ctx.lineWidth = 0.8;
    for (let i = 0; i <= 8; i++) {
      const [x, y] = onArc(22.5, -1, 16.5, (i + 1) / 10);
      ctx.fillStyle = BEADS[Math.min(i, 8 - i) % 3]; ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
