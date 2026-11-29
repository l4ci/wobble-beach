import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#d6303c', EDGE = '#7a1520', STRIPE = '#fbfaf6', ZIP = '#c9ced4', ZIP_EDGE = '#5c6070';

/** Trainingsjacke: Stehkragen, Reißverschluss mit Zipper, je zwei weiße Seitenstreifen entlang der Rundung, Rippbund am Saum. Symmetrisch, kein `facing`. */
export const tracksuit: SkinPart = {
  id: 'tracksuit', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Jacke
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Seitenstreifen folgen der Bauchrundung
    ctx.strokeStyle = STRIPE; ctx.lineWidth = 2.4;
    for (const s of [-1, 1]) for (const o of [0, 5]) {
      ctx.beginPath(); ctx.moveTo(s * (18 + o), -2); ctx.quadraticCurveTo(s * (32 + o), 16, s * (29 + o), 37); ctx.stroke();
    }
    // Rippbund am Saum
    ctx.fillStyle = edge; ctx.fillRect(-42, 36, 84, 8);
    ctx.strokeStyle = fill; ctx.lineWidth = 0.8;
    for (let x = -38; x <= 38; x += 4) { ctx.beginPath(); ctx.moveTo(x, 37.5); ctx.lineTo(x, 43); ctx.stroke(); }
    // Stehkragen
    ctx.fillStyle = edge;
    ctx.beginPath(); ctx.moveTo(-14, -2); ctx.lineTo(14, -2); ctx.quadraticCurveTo(0, 7, -14, -2); ctx.fill();
    // Reißverschluss mit Zipper
    ctx.strokeStyle = ZIP_EDGE; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, 36); ctx.stroke();
    ctx.fillStyle = ZIP; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(-2.2, 5, 4.4, 7, 1.2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
