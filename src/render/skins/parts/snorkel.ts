import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';

const FILL = '#ffd23f', EDGE = '#1b1b22', RUBBER = '#2a2d3a';

// Koordinaten am Mund-Anker (+x = Blickseite, gerichtet über `facing`): Das Mundstück sitzt auf der Mundöffnung (x 2,5, y 4),
// das Rohr läuft unter der Wange nach hinten und an der Wange hoch, hinter dem hinteren Auge vorbei. Der Mund bleibt geschlossen (face.ts).
export const snorkel: SkinPart = {
  id: 'snorkel',
  anchor: 'mouth', swatch: FILL,
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const fill = f.tint?.fill ?? FILL;
    // Rohr
    ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(-10, 5); ctx.quadraticCurveTo(-15.5, 5, -15.5, -1); ctx.lineTo(-15.5, -6);
    ctx.strokeStyle = f.tint?.edge ?? EDGE; ctx.lineWidth = 4.4; ctx.stroke();
    ctx.strokeStyle = fill; ctx.lineWidth = 2.4; ctx.stroke();
    // Ringe am Rohr und Kappe oben
    ctx.beginPath(); ctx.moveTo(-17, -2.5); ctx.lineTo(-14, -2.5); ctx.strokeStyle = RUBBER; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(-17.4, -8, 3.8, 2.6, 1); fillStroke(ctx, RUBBER, EDGE);
    // Mundstück
    ctx.beginPath(); ctx.ellipse(2.5, 4.4, 3.6, 2.8, 0, 0, Math.PI * 2); fillStroke(ctx, RUBBER, EDGE);
    ctx.beginPath(); ctx.ellipse(2.5, 4.4, 1.6, 1.1, 0, 0, Math.PI * 2); ctx.fillStyle = '#11131a'; ctx.fill();
    ctx.restore();
  },
};
