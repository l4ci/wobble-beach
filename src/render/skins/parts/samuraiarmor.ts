import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

/** Swing strength of the skirt plates: heavy lacquered plates on short cords, so low. */
const STRENGTH = 0.5;
const FILL = '#2b2b33', EDGE = '#0c0c10', GOLD = '#f4c64e', GOLD_EDGE = '#8a6015', LACE = '#d23a2a';

/** Mixes a hex colour with white (k = 0 … 1): lacquer shine for the base and variant colour. */
function sheen(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16), mix = (c: number) => Math.round(c + (255 - c) * k).toString(16).padStart(2, '0');
  return `#${mix(n >> 16)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

/** Curved plate edge at height y (centre higher than the sides). */
const curve = (y: number, x: number): number => y + (x * x) / 400;

/** Lacing knot (crossed cord) at (x, y). */
function knot(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.beginPath(); ctx.moveTo(x - 1.8, y - 1.8); ctx.lineTo(x + 1.8, y + 1.8); ctx.moveTo(x + 1.8, y - 1.8); ctx.lineTo(x - 1.8, y + 1.8); ctx.stroke();
}

/**
 * Samurai armour (Dō) matching the kabuto: smooth breastplate with lacquer shine and gold rim, below it two wide
 * lacquered lames with a light bevel and red lacing knots, shoulder plates (sode) on both sides, gold belt
 * and a skirt of separate plates (kusazuri). Symmetric; the low neck edge leaves the face clear.
 */
export const samuraiarmor: SkinPart = {
  id: 'samuraiarmor', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE, shine = sheen(fill, 0.28);
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Lames: two wide lacquered plates, each with a light bevel on top and a dark shadow edge below
    const BOW = (42 * 42) / 400;
    const band = (y: number, h: number, style: string): void => {
      ctx.fillStyle = style; ctx.beginPath(); ctx.moveTo(-42, curve(y, -42)); ctx.quadraticCurveTo(0, y - BOW, 42, curve(y, 42));
      ctx.lineTo(42, curve(y + h, 42)); ctx.quadraticCurveTo(0, y + h - BOW, -42, curve(y + h, -42)); ctx.closePath(); ctx.fill();
    };
    for (const y of [14.5, 21.5]) { band(y, 2.2, shine); band(y + 5.4, 1.8, edge); }
    ctx.strokeStyle = LACE; ctx.lineWidth = 1.3;
    for (const y of [18, 25]) for (const x of [-12, 12]) knot(ctx, x, curve(y, x));
    // Breastplate: smooth plate with a shine spot and gold rim
    ctx.fillStyle = fill; ctx.strokeStyle = GOLD; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-26, -2); ctx.lineTo(26, -2); ctx.quadraticCurveTo(29, 8, 25, 13);
    ctx.quadraticCurveTo(0, 17, -25, 13); ctx.quadraticCurveTo(-29, 8, -26, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = shine; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-17, 6.5); ctx.quadraticCurveTo(-8, 10.5, 4, 10); ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 7, 22, -1); ctx.stroke();
    // Shoulder plates (sode): one large plate per side with a gold rim, shine bevel on top and one lame edge
    for (const sx of [-1, 1]) {
      const x = sx < 0 ? -42 : 21;
      ctx.fillStyle = fill; ctx.strokeStyle = GOLD; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(x, -1, 21, 17, 3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = shine; ctx.fillRect(x + 1.5, 1, 18, 1.8);
      ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x + 1, 8.5); ctx.lineTo(x + 20, 8.5); ctx.stroke();
    }
    // Belt
    ctx.fillStyle = GOLD; ctx.strokeStyle = GOLD_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.rect(-42, 29, 84, 3.2); ctx.fill(); ctx.stroke();
    // Plate skirt (kusazuri): separate plates with a gap and shine edge; each plate hangs from the belt and swings
    // about its top middle with the movement (#2302)
    for (const x of [-42, -21, 0, 21]) {
      const cx = x + 10.5, p = swingPath(ctx, f, [cx, 32.5], [cx, 38], STRENGTH, 1);
      p.rigid(cx, 38, () => {
        ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.rect(x + 0.8, 32.5, 19.4, 10.8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = shine; ctx.fillRect(x + 2, 34, 17, 1.6);
      });
    }
    ctx.restore();
  },
};
