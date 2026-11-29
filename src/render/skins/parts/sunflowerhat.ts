import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const PETAL = '#ffcb1f', PETAL_EDGE = '#b8860b', DISC = '#6b3f1d', DISC_EDGE = '#3a200c', SEED = '#8c5a2b';
const LEAF = '#5cb85c', LEAF_EDGE = '#2f7a34';

/**
 * Sonnenblumenhut zu Mittsommer: eine grüne Blattkappe liegt auf dem Kopf (Unterkante folgt der Kopfrundung), darauf
 * eine große Sonnenblume in Dreiviertelansicht, deren Blüte zur Blickrichtung zeigt (+x auf Seite 0, −x auf Seite 1
 * über `PartFrame.facing`). Die Augen bleiben frei.
 */
export const sunflowerhat: SkinPart = {
  id: 'sunflowerhat',
  anchor: 'head-top', swatch: PETAL,
  draw(ctx, f) {
    const petal = f.tint?.fill ?? PETAL, petalEdge = f.tint?.edge ?? PETAL_EDGE;
    beginHat(ctx, f, true, 1.6);
    // Stiel
    ctx.strokeStyle = LEAF_EDGE; ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.moveTo(-1, 0); ctx.quadraticCurveTo(0, -8, 2, -14); ctx.stroke();
    ctx.strokeStyle = LEAF; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-1, 0); ctx.quadraticCurveTo(0, -8, 2, -14); ctx.stroke();
    // Blüte: zur Blickrichtung gedreht (Ellipse), Blütenblätter rundum, dann die Scheibe
    ctx.save(); ctx.translate(3, -22); ctx.rotate(0.12); ctx.scale(0.72, 1);
    ctx.lineWidth = 1.2 / 0.72;
    for (const [n, r, off] of [[12, 17, 0], [12, 15, Math.PI / 12]] as const) {
      for (let k = 0; k < n; k++) {
        const a = off + (k / n) * Math.PI * 2;
        ctx.save(); ctx.rotate(a);
        ctx.beginPath(); ctx.moveTo(0, -7); ctx.quadraticCurveTo(4, -r * 0.7, 0, -r); ctx.quadraticCurveTo(-4, -r * 0.7, 0, -7); ctx.closePath();
        fillStroke(ctx, petal, petalEdge);
        ctx.restore();
      }
    }
    ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, Math.PI * 2); fillStroke(ctx, DISC, DISC_EDGE);
    ctx.fillStyle = SEED;
    for (const [x, y] of [[-3, -3], [2, -4], [4, 1], [-1, 2], [-4, 3], [1, 5], [5, -2]] as const) {
      ctx.beginPath(); ctx.arc(x, y, 1.1, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // Blattkappe auf dem Kopf: zwei Blätter, die an den Seiten anliegen
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-20, 11); ctx.quadraticCurveTo(-20, -2, -4, -2); ctx.quadraticCurveTo(10, -3, 21, 9);
    ctx.quadraticCurveTo(0, 14, -20, 11); ctx.closePath();
    fillStroke(ctx, LEAF, LEAF_EDGE);
    ctx.strokeStyle = LEAF_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-15, 8); ctx.quadraticCurveTo(-8, 2, 0, 4); ctx.moveTo(1, 4); ctx.quadraticCurveTo(10, 3, 16, 8);
    ctx.moveTo(-9, 5); ctx.lineTo(-10, 9); ctx.moveTo(8, 4.5); ctx.lineTo(9, 9); ctx.stroke();
    ctx.restore();
  },
};
