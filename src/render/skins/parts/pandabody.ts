import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#f6f4ef', EDGE = '#5c5a60', BLACK = '#26242a';

/**
 * Pandakostüm: weißer Fellanzug mit dem schwarzen Band über die Schultern und schwarzen Armflecken an Flanke und
 * Bauchrand, zur Blickseite ausgerichtet (`facing`, +x = vorne); Bauch und Unterkörper bleiben weiß. Der Halsrand bleibt unter
 * dem Gesicht.
 */
export const pandabody: SkinPart = {
  id: 'pandabody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    ctx.fillStyle = BLACK;
    // Schulterband: unter dem Hals quer über den Oberkörper, unten leicht gebogen
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 9);
    ctx.quadraticCurveTo(0, 17, -42, 9); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(42, 9); ctx.quadraticCurveTo(0, 17, -42, 9); ctx.stroke();
    // Arme: hinterer Fleck an der Flanke, vorderer am Bauchrand, beide hängen vom Band herab
    for (const [x, y, rx, ry, rot] of [[-19, 19, 10, 14, 0.3], [31, 17, 8, 13, -0.3]] as const) {
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fill();
    }
    // Halsrand
    ctx.strokeStyle = fill; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
