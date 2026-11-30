import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#f7f7f4', EDGE = '#9aa0a8', WING = '#b9bfc8', WING_EDGE = '#6a6e76', TIP = '#2b2a30', FEET = '#f5c21b', FEET_EDGE = '#a37a06';

/**
 * Möwenkostüm (#1733): weißer Körper mit angelegten grauen Flügeln und schwarzen Flügelspitzen, hinten der ganze Flügel,
 * vorne sein Rand (`facing`, +x = vorne), unten zwei gelbe Füße. Der Halsrand bleibt unter dem Gesicht; das Muster folgt
 * der Blickrichtung, damit beide Seiten Spiegelbilder sind.
 */
export const seagullbody: SkinPart = {
  id: 'seagullbody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = FILL; ctx.fillRect(-42, -2, 84, 46);
    // Hinterer Flügel: grau, nach hinten unten spitz, mit schwarzer Spitze und weißen Tupfen
    ctx.fillStyle = WING; ctx.strokeStyle = WING_EDGE; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-6, 4);
    ctx.quadraticCurveTo(-30, 2, -38, 30);
    ctx.quadraticCurveTo(-22, 26, -8, 18); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = TIP;
    ctx.beginPath(); ctx.moveTo(-31, 17);
    ctx.quadraticCurveTo(-35, 23, -38, 30);
    ctx.quadraticCurveTo(-30, 28.5, -24, 25); ctx.closePath(); ctx.fill();
    ctx.fillStyle = FILL;
    ctx.beginPath(); ctx.arc(-32, 26, 1.3, 0, Math.PI * 2); ctx.fill();
    // Vorderer Flügel: schmaler Rand an der Seite
    ctx.fillStyle = WING; ctx.strokeStyle = WING_EDGE;
    ctx.beginPath(); ctx.moveTo(24, 5); ctx.quadraticCurveTo(36, 16, 34, 31); ctx.quadraticCurveTo(26, 22, 21, 8); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = TIP;
    ctx.beginPath(); ctx.moveTo(35.2, 24); ctx.quadraticCurveTo(35, 28, 34, 31); ctx.quadraticCurveTo(31, 28, 29.5, 24.5); ctx.closePath(); ctx.fill();
    // Füße
    ctx.fillStyle = FEET; ctx.strokeStyle = FEET_EDGE; ctx.lineWidth = 1.2;
    for (const x of [-8, 14]) { ctx.beginPath(); ctx.ellipse(x, 39.5, 8, 3.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    // Halsrand
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
