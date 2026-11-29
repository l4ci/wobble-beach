import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#c9963e', EDGE = '#6b4a14', SHINE = '#f3d58c', GLASS = '#bfe3ef';

/**
 * Taucherhelm aus Messing in Dreiviertelansicht: Kuppel mit Luftventil, Bolzenring um das offene Sichtfenster vorne
 * (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), hinten ein Seitenbullauge. Die Unterkante folgt der Kopfform;
 * das Fenster lässt die Augen frei.
 */
const WIN_X = 10, WIN_Y = 20, WIN_R = 17, WIN_A = 0.237;
export const divinghelmet: SkinPart = {
  id: 'divinghelmet',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    ctx.translate(0, 1);
    // Luftventil oben, leicht nach hinten versetzt
    ctx.beginPath(); ctx.rect(-7, -35, 8, 8); fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.rect(-10, -38, 14, 4); fillStroke(ctx, fill, edge);
    // Kuppel; vorne das runde Sichtfenster, hinten reicht sie entlang der Kopfform tiefer
    ctx.beginPath(); ctx.moveTo(-29, 15); ctx.lineTo(-31, 0); ctx.bezierCurveTo(-31, -22, -16, -29, 0, -29);
    ctx.bezierCurveTo(16, -29, 30, -21, 30, -2); ctx.lineTo(26.5, 16);
    ctx.lineTo(23.0247940809487, 16.008611697386126); ctx.bezierCurveTo(22.453012836957587, 13.64137338331026, 21.792574338080225, 7.655705273198193, 20.567369460601295, 6.683442536332782); ctx.arc(WIN_X, WIN_Y, WIN_R, -0.9, -Math.PI + WIN_A, true);
    ctx.bezierCurveTo(-10, 16, -13, 16.5, -18, 16.5); ctx.quadraticCurveTo(-24, 16.5, -29, 15); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Glanz hinten oben
    ctx.strokeStyle = SHINE; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-24, -14); ctx.quadraticCurveTo(-17, -23, -6, -25); ctx.stroke();
    // Bolzenring um das Fenster
    ctx.strokeStyle = edge; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(23.80243144946393, 15.820781659616063); ctx.bezierCurveTo(23.18487858335049, 13.264043709579646, 22.42963687259939, 7.139962007946094, 21.064657435217825, 6.056781008630795); ctx.arc(WIN_X, WIN_Y, WIN_R + 0.8, -0.9, -Math.PI + WIN_A, true); ctx.stroke();
    ctx.fillStyle = SHINE;
    for (const a of [-1.0, -1.57, -2.14, -2.74]) {
      ctx.beginPath(); ctx.arc(WIN_X + Math.cos(a) * (WIN_R + 0.8), WIN_Y + Math.sin(a) * (WIN_R + 0.8), 1.4, 0, Math.PI * 2); ctx.fill();
    }
    // Seitenbullauge hinten
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(-19, -6, 4.5, 0, Math.PI * 2); fillStroke(ctx, GLASS, edge);
    ctx.restore();
  },
};
