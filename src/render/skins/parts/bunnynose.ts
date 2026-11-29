import type { SkinPart } from '../types';

const FILL = '#f7739f', EDGE = '#8f2f57', WHISKER = '#2e2428';

/**
 * Hasennase zu Ostern: große rosa Herznase zwischen Augen und Mund, daneben je drei kräftige, gefächerte Schnurrhaare
 * unter den Augen, damit sie auch auf kleinen Kacheln lesbar ist.
 * Sitzt wie die Karottennase im Brillen-Rahmen und folgt der Blickrichtung (`facing`); die Augen bleiben frei.
 */
export const bunnynose: SkinPart = {
  id: 'bunnynose', anchor: 'eye-line', swatch: FILL,
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // Schnurrhaare: dunkel und kräftig, von der Nase gefächert weit nach außen, unter den Augen
    ctx.strokeStyle = WHISKER; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      for (const [y0, y1] of [[5.6, 3.2], [6.4, 6], [7.2, 8.4]] as const) {
        ctx.moveTo(0.5 + s * 5, y0); ctx.quadraticCurveTo(0.5 + s * 13, y0 + (y1 - y0) * 0.35, 0.5 + s * 22.5, y1);
      }
    }
    ctx.stroke();
    // Nase: große, abgerundete, nach unten zeigende Herzform
    ctx.fillStyle = f.tint?.fill ?? FILL; ctx.strokeStyle = f.tint?.edge ?? EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0.5, 3.4);
    ctx.bezierCurveTo(-1.5, 1.2, -5.2, 2, -4.6, 4.4); ctx.quadraticCurveTo(-3.6, 6.6, 0.5, 8.2);
    ctx.quadraticCurveTo(4.6, 6.6, 5.6, 4.4); ctx.bezierCurveTo(6.2, 2, 2.5, 1.2, 0.5, 3.4); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Glanzpunkt
    ctx.fillStyle = '#fde1ec'; ctx.beginPath(); ctx.arc(-1.6, 4, 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
