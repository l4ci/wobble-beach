import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#efe6cf', EDGE = '#8f8266', SHADE = '#d8ccb0';

/** Mumienbinden um den Körper: schräg gewickelte Leinenlagen mit Schattenkante und ein loses Ende, das vorne herabhängt (über `PartFrame.facing`, +x = vorne); tiefer Halsrand lässt das Gesicht frei. */
export const mummybody: SkinPart = {
  id: 'mummybody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Bindenlagen, abwechselnd geneigt
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) {
      const y = 4 + i * 7, d = i % 2 ? 3 : -3;
      ctx.fillStyle = SHADE; ctx.strokeStyle = edge;
      ctx.beginPath(); ctx.moveTo(-42, y - d); ctx.lineTo(42, y + d); ctx.lineTo(42, y + d + 2); ctx.lineTo(-42, y - d + 2); ctx.closePath();
      ctx.fill();
      ctx.beginPath(); ctx.moveTo(-42, y - d); ctx.lineTo(42, y + d); ctx.stroke();
    }
    // Halsrand
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    // Loses Ende vorne
    ctx.fillStyle = fill; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(10, 16); ctx.lineTo(17, 15); ctx.lineTo(19, 31); ctx.lineTo(16, 29); ctx.lineTo(13, 32); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
