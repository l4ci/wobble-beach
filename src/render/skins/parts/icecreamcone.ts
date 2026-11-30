import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';

const SCOOP = '#ff9ec4', SCOOP_EDGE = '#c2457e', WAFFLE = '#e3ad62', WAFFLE_EDGE = '#8a5a24', CHERRY = '#e8323c';

/** Waffeltüte: offenes Ende unter der Kugel, Spitze schräg nach außen unten. */
function cone(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath(); ctx.moveTo(3.4, 4.2); ctx.lineTo(11.8, 4.2); ctx.lineTo(11, 13.6); ctx.closePath();
}

// Koordinaten am Mund-Anker (+x = Blickseite, gerichtet über `facing`): Die rosa Kugel mit Kirsche liegt an der dunklen
// Mundöffnung (x 2,5), als würde die Figur daran lecken; die Waffeltüte hängt darunter, die Spitze schräg nach außen unten.
export const icecreamcone: SkinPart = {
  id: 'icecreamcone',
  anchor: 'mouth', swatch: SCOOP,
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const fill = f.tint?.fill ?? SCOOP, edge = f.tint?.edge ?? SCOOP_EDGE;
    ctx.beginPath(); ctx.ellipse(2.5, 3.4, 2.4, 2.2, 0, 0, Math.PI * 2); ctx.fillStyle = '#5a2a0a'; ctx.fill();
    ctx.strokeStyle = '#241a14'; ctx.lineWidth = 1; ctx.stroke();
    // Waffeltüte mit Gittermuster
    cone(ctx); ctx.fillStyle = WAFFLE; ctx.fill();
    ctx.save(); cone(ctx); ctx.clip();
    ctx.strokeStyle = WAFFLE_EDGE; ctx.lineWidth = 0.6; ctx.beginPath();
    for (let k = -8; k <= 20; k += 3.2) { ctx.moveTo(k, 3); ctx.lineTo(k + 11, 14); ctx.moveTo(k + 11, 3); ctx.lineTo(k, 14); }
    ctx.stroke(); ctx.restore();
    cone(ctx); ctx.strokeStyle = WAFFLE_EDGE; ctx.lineWidth = 1; ctx.stroke();
    // Kugel, Tropfen und Kirsche
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(7.6, 1.2, 4.7, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.ellipse(9.8, 6.4, 1.1, 1.8, 0, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
    ctx.beginPath(); ctx.arc(6.2, -0.6, 1.2, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.beginPath(); ctx.arc(8.6, -4.4, 1.4, 0, Math.PI * 2); fillStroke(ctx, CHERRY, '#8a1a20');
    ctx.restore();
  },
};
