import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#ffd21f', EDGE = '#9a7a00', STRIPE = '#26221c', WING = '#e6f3ff', WING_EDGE = '#7e9fbd';

/** Bienenkostüm: gelb-schwarz geringelter Körper, zwei kleine Flügel auf dem Rücken (über `PartFrame.facing`, +x = vorne); tiefer Halsrand lässt das Gesicht frei. */
export const beebody: SkinPart = {
  id: 'beebody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = FILL; ctx.fillRect(-42, -2, 84, 46);
    // Ringel
    ctx.fillStyle = STRIPE;
    for (const y of [8, 20, 32]) {
      ctx.beginPath(); ctx.moveTo(-42, y - 2); ctx.quadraticCurveTo(0, y + 3, 42, y - 2); ctx.lineTo(42, y + 4); ctx.quadraticCurveTo(0, y + 9, -42, y + 4); ctx.closePath(); ctx.fill();
    }
    // Halsrand
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    // Flügel auf dem Rücken: zwei Tropfen, die von einer Wurzel nach hinten fächern
    ctx.fillStyle = WING; ctx.strokeStyle = WING_EDGE; ctx.lineWidth = 1.2;
    for (const [tx, ty] of [[-23, -1], [-24, 15]] as const) {
      const nx = -(ty - 8) * 0.3, ny = (tx + 4) * 0.3;
      ctx.beginPath(); ctx.moveTo(-4, 8);
      ctx.bezierCurveTo(-4 + nx, 8 + ny, tx + nx, ty + ny, tx, ty);
      ctx.bezierCurveTo(tx - nx, ty - ny, -4 - nx, 8 - ny, -4, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-6, 8); ctx.lineTo((tx - 4) / 2 + 1, (ty + 8) / 2); ctx.stroke();
    }
    ctx.restore();
  },
};
