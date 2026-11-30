import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#2a2630', EDGE = '#0d0b12', CHEST = '#8a8494', CHEST_EDGE = '#55505e', FUR = '#4a4454';

/**
 * Katzenkostüm: schwarzer Fellanzug mit hellgrauem, unten gezotteltem Brustlatz unter dem Hals zur Blickseite
 * (`facing`, +x = vorne); feine hellere Fellstriche halten den dunklen Anzug lesbar. Der Halsrand bleibt unter dem
 * Gesicht.
 */
export const catbody: SkinPart = {
  id: 'catbody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Fellstriche auf Rücken und Flanke
    ctx.strokeStyle = FUR; ctx.lineWidth = 1.3;
    for (const [x, y] of [[-28, 12], [-20, 22], [-31, 30], [-14, 34]] as const) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x - 3, y + 3, x - 2, y + 6); ctx.stroke();
    }
    // Heller Brustlatz unter dem Hals, unten in weichen Fellzotteln auslaufend
    ctx.beginPath(); ctx.moveTo(2, 2); ctx.quadraticCurveTo(15, 6, 28, 1);
    ctx.quadraticCurveTo(30, 12, 25, 19);
    ctx.quadraticCurveTo(22, 25, 19, 20); ctx.quadraticCurveTo(15, 28, 11, 20); ctx.quadraticCurveTo(7, 24, 5, 17);
    ctx.quadraticCurveTo(1, 10, 2, 2); ctx.closePath();
    ctx.fillStyle = CHEST; ctx.strokeStyle = CHEST_EDGE; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    // Halsrand
    ctx.strokeStyle = edge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
