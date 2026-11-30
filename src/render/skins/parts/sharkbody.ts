import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#7f909f', EDGE = '#34404b', BELLY = '#f2f5f7', BELLY_EDGE = '#b5bec6';

/**
 * Haikostüm: grauer Anzug mit hellem Bauch zur Blickseite (`facing`, +x = vorne), Kiemenschlitzen und einer angelegten
 * Brustflosse. Die Rückenflosse steht hinten oben aus der Silhouette (`drawBehind`, ungeclippt hinter dem Körper);
 * der Anzug selbst folgt der Körperkontur. Der Halsrand bleibt unter dem Gesicht.
 */
export const sharkbody: SkinPart = {
  id: 'sharkbody', anchor: 'body', swatch: FILL, clipToBody: true,
  drawBehind(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.6;
    // Rückenflosse: Wurzel am oberen Rücken, Spitze nach hinten oben gebogen
    ctx.beginPath(); ctx.moveTo(-12, 4);
    ctx.quadraticCurveTo(-25, -4, -37, -15);
    ctx.quadraticCurveTo(-36, 2, -31, 20); ctx.closePath();
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.fill(); ctx.stroke();
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Heller Bauch, zur Blickseite versetzt
    ctx.beginPath(); ctx.ellipse(10, 24, 22, 19, 0, 0, Math.PI * 2);
    ctx.fillStyle = BELLY; ctx.strokeStyle = BELLY_EDGE; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    // Kiemen vor dem Bauch
    ctx.strokeStyle = edge; ctx.lineWidth = 1.3;
    for (const x of [-4, -9, -14]) { ctx.beginPath(); ctx.moveTo(x + 2, 6); ctx.quadraticCurveTo(x - 1.5, 12, x + 1, 18); ctx.stroke(); }
    // Angelegte Brustflosse am Bauchrand
    ctx.beginPath(); ctx.moveTo(-6, 22); ctx.quadraticCurveTo(-18, 30, -22, 38); ctx.quadraticCurveTo(-11, 34, -1, 27); ctx.closePath();
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ctx.fill(); ctx.stroke();
    // Halsrand
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
