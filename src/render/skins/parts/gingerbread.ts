import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { beginHat } from './hat';

// Match the existing Gingerbread material's icing and gumdrops without painting over its cookie colour.
const ICING = '#fffaf2', SHADE = '#e8dccb', GUMDROP = '#e0383e';

export const icingoutfit: SkinPart = {
  id: 'icingoutfit', anchor: 'body', swatch: ICING, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    // Piped collar and hem, with little scallops rather than a solid garment.
    for (const y of [2, 33]) {
      ctx.moveTo(-30, y);
      for (let x = -30; x < 30; x += 10) ctx.bezierCurveTo(x + 2.5, y - 4, x + 7.5, y + 4, x + 10, y);
    }
    ctx.strokeStyle = f.tint?.edge ?? SHADE; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = f.tint?.fill ?? ICING; ctx.lineWidth = 3.2; ctx.stroke();
    // The same red gumdrops as the skin, at its three front-button positions.
    for (const [x, y] of [[10, 5], [12, 16], [12, 27]]) {
      ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = GUMDROP; ctx.fill(); ctx.strokeStyle = '#bf262c'; ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(x - 1, y - 1, 0.8, 0, Math.PI * 2); ctx.fillStyle = ICING; ctx.fill();
    }
    ctx.restore();
  },
};

/** A piped U-shaped smile. It replaces the expression mouth (`mouth: 'hidden'`). */
export const icingsmile: SkinPart = {
  id: 'icingsmile', anchor: 'mouth', swatch: ICING, mouth: 'hidden',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-10, 2); ctx.bezierCurveTo(-7, 11, 7, 11, 10, 2);
    ctx.strokeStyle = f.tint?.edge ?? SHADE; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = f.tint?.fill ?? ICING; ctx.lineWidth = 3.2; ctx.stroke();
    ctx.restore();
  },
};

export const icingswirl: SkinPart = {
  id: 'icingswirl', anchor: 'head-top', swatch: ICING,
  draw(ctx, f) {
    beginHat(ctx, f, true);
    ctx.beginPath(); ctx.moveTo(-15, 2);
    ctx.bezierCurveTo(-12, -5, -8, -9, 0, -9);
    ctx.bezierCurveTo(10, -9, 12, -19, 3, -21);
    ctx.bezierCurveTo(-5, -23, -10, -17, -5, -14);
    ctx.bezierCurveTo(0, -11, 4, -15, 1, -17);
    ctx.strokeStyle = f.tint?.edge ?? SHADE; ctx.lineWidth = 8; ctx.stroke();
    ctx.strokeStyle = f.tint?.fill ?? ICING; ctx.lineWidth = 5.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-15, 2); ctx.quadraticCurveTo(0, -1, 15, 2);
    ctx.strokeStyle = f.tint?.edge ?? SHADE; ctx.lineWidth = 8; ctx.stroke();
    ctx.strokeStyle = f.tint?.fill ?? ICING; ctx.lineWidth = 5.5; ctx.stroke();
    ctx.restore();
  },
};
