import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#d9a150', EDGE = '#5e3a10', BELLY = '#f3dcae', FUR = '#b9782a';

/** Fellstriche: kurze Bögen auf Rücken und Seiten (Start, Kontrollpunkt, Ende). */
const STROKES = [
  [-30, 6, -33, 10, -31, 14], [-22, 12, -25, 16, -23, 20], [-33, 22, -36, 26, -34, 30],
  [-24, 28, -27, 32, -25, 36], [-14, 22, -17, 26, -15, 30], [-15, 6, -18, 9, -16, 13],
] as const;

/**
 * Löwenkostüm: lohfarbener Fellanzug mit cremefarbenem Bauch zur Blickseite (`facing`, +x = vorne), ein paar
 * Fellstrichen und einem kleinen Brustbüschel in Mähnenfarbe am Halsrand. Der Halsrand bleibt unter dem Gesicht.
 */
export const lionbody: SkinPart = {
  id: 'lionbody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Bauch mit gezackter Fellkante
    ctx.beginPath(); ctx.moveTo(-2, 30);
    ctx.quadraticCurveTo(-3, 12, 10, 8);
    ctx.lineTo(13, 11); ctx.lineTo(16, 7); ctx.lineTo(19, 10); ctx.lineTo(23, 7);
    ctx.quadraticCurveTo(32, 14, 31, 30); ctx.quadraticCurveTo(30, 43, 14, 43.5); ctx.quadraticCurveTo(-1, 43, -2, 30);
    ctx.closePath(); ctx.fillStyle = BELLY; ctx.fill();
    // Fellstriche
    ctx.strokeStyle = FUR; ctx.lineWidth = 1.4;
    for (const [x0, y0, cx, cy, x1, y1] of STROKES) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy, x1, y1); ctx.stroke(); }
    // Brustbüschel in Mähnenfarbe unter dem Halsrand
    ctx.fillStyle = FUR;
    ctx.beginPath(); ctx.moveTo(4, 1); ctx.lineTo(8, 9); ctx.lineTo(11, 3); ctx.lineTo(14, 10); ctx.lineTo(17, 3); ctx.lineTo(21, 8); ctx.lineTo(24, 0); ctx.closePath(); ctx.fill();
    // Halsrand
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
