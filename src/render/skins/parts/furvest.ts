import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#8a5a32', EDGE = '#3f2410', TRIM = '#efe3cc', TRIM_EDGE = '#9c8a6c';

/** Offene Fellweste: zwei Vorderteile mit zottigem Saum, heller Fellbesatz an der Öffnung und Fellstriche; symmetrisch, die Körpermitte bleibt frei. */
export const furvest: SkinPart = {
  id: 'furvest', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      // Vorderteil mit zackigem Fellsaum
      ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(s * 40.5, -2); ctx.lineTo(s * 10, -2); ctx.lineTo(s * 7, 36);
      for (let x = 7; x < 40; x += 5) { ctx.lineTo(s * (x + 2.5), 40); ctx.lineTo(s * (x + 5), 35); }
      ctx.lineTo(s * 40.5, 35); ctx.closePath();
      ctx.fill(); ctx.stroke();
      // Fellstriche
      ctx.lineWidth = 1.2; ctx.beginPath();
      for (const [x, y] of [[18, 8], [30, 6], [24, 17], [33, 16], [16, 26], [29, 27], [34, 28]]) {
        ctx.moveTo(s * x, y); ctx.lineTo(s * (x + 2), y + 4); ctx.moveTo(s * (x + 3), y - 1); ctx.lineTo(s * (x + 5), y + 3);
      }
      ctx.stroke();
      // Heller Fellbesatz entlang der Öffnung
      ctx.fillStyle = TRIM; ctx.strokeStyle = TRIM_EDGE; ctx.lineWidth = 1;
      const inner = (y: number): number => 10 - (y + 2) * 3 / 38;
      ctx.beginPath(); ctx.moveTo(s * 10, -2); ctx.lineTo(s * 16, -2);
      for (let y = -2; y < 36; y += 6) ctx.bezierCurveTo(s * (inner(y + 1) + 11), y + 1, s * (inner(y + 5) + 11), y + 5, s * (inner(y + 6) + 6), y + 6);
      ctx.lineTo(s * inner(38), 38); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
