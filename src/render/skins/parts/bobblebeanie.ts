import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#3aa39a', EDGE = '#1b5953', BOBBLE = '#f6f1e4', BOBBLE_EDGE = '#a39a86';

/** Quadratische Bézier-Koordinate. */
const q = (a: number, c: number, b: number, t: number): number => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * b;

/**
 * Strickmütze mit Bommel in Dreiviertelansicht: Kuppel mit Maschenreihen und Wollbommel, gerippter Umschlag, der der
 * Kopfform folgt (hinten tiefer an der Kopfseite, vorne über den Augen; +x auf Seite 0, −x auf Seite 1 über
 * `PartFrame.facing`). Die Maschenreihen rücken zur Blickseite. Die Augen bleiben frei.
 */
export const bobblebeanie: SkinPart = {
  id: 'bobblebeanie',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-25, -20, 25, 13]);
    // Wollbommel hinter der Kuppel: Flauschrand aus Bögen, zwei Fadenstriche
    const bx = -1, by = -24;
    ctx.fillStyle = BOBBLE; ctx.strokeStyle = BOBBLE_EDGE; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a0 = i * Math.PI / 5, a1 = a0 + Math.PI / 5, am = (a0 + a1) / 2;
      if (i === 0) ctx.moveTo(bx + Math.cos(a0) * 7.5, by + Math.sin(a0) * 7.5);
      ctx.quadraticCurveTo(bx + Math.cos(am) * 10, by + Math.sin(am) * 9, bx + Math.cos(a1) * 7.5, by + Math.sin(a1) * 7.5);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(bx - 3, by - 1); ctx.quadraticCurveTo(bx - 1, by + 1, bx - 3, by + 4); ctx.moveTo(bx + 2, by - 3); ctx.quadraticCurveTo(bx + 4, by, bx + 2, by + 3); ctx.stroke();
    // Kuppel
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-22, 6); ctx.bezierCurveTo(-24, -12, -12, -18, 1, -18); ctx.bezierCurveTo(14, -18, 23, -12, 22, 3); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Maschenreihen, zur Blickseite versetzt
    ctx.lineWidth = 1.1;
    for (const x of [-12, -4, 4.5, 12.5]) {
      ctx.beginPath();
      for (let y = -13 + Math.abs(x - 1) * 0.25; y < 0; y += 4) { ctx.moveTo(x - 2, y); ctx.lineTo(x, y + 2); ctx.lineTo(x + 2, y); }
      ctx.stroke();
    }
    // Gerippter Umschlag: hinten tiefer, vorne höher
    const top = [[-24, 3], [-1, -3], [23, 0]] as const, bottom = [[-24, 13], [-1, 11], [23, 8]] as const;
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(top[0][0], top[0][1]); ctx.quadraticCurveTo(top[1][0], top[1][1], top[2][0], top[2][1]);
    ctx.quadraticCurveTo(25, 4, bottom[2][0], bottom[2][1]); ctx.quadraticCurveTo(bottom[1][0], bottom[1][1], bottom[0][0], bottom[0][1]);
    ctx.quadraticCurveTo(-26, 8, top[0][0], top[0][1]); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.1; ctx.beginPath();
    for (let i = 1; i < 11; i++) {
      const t = i / 11;
      ctx.moveTo(q(top[0][0], top[1][0], top[2][0], t), q(top[0][1], top[1][1], top[2][1], t) + 2.2);
      ctx.lineTo(q(bottom[0][0], bottom[1][0], bottom[2][0], t), q(bottom[0][1], bottom[1][1], bottom[2][1], t) - 2.2);
    }
    ctx.stroke();
    ctx.restore();
  },
};
