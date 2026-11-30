import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#e2452f', EDGE = '#7a1a0e', PLATE = '#f6a487', PLATE_EDGE = '#b8543c';

/**
 * Krabbenkostüm: roter Panzeranzug mit hellen, quer gegliederten Bauchplatten zur Blickseite (`facing`, +x = vorne)
 * und drei kurzen Beinstummeln, die hinten unten auf den Anzug gezeichnet sind. Der Halsrand bleibt unter dem Gesicht.
 */
export const crabbody: SkinPart = {
  id: 'crabbody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Panzerpunkte auf dem Rücken
    ctx.fillStyle = edge;
    for (const [x, y, r] of [[-20, 8, 1.6], [-28, 14, 1.3], [-13, 14, 1.2]] as const) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    // Bauchplatten: ovales Schild mit Quersegmenten
    ctx.beginPath(); ctx.ellipse(11, 25, 19, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = PLATE; ctx.strokeStyle = PLATE_EDGE; ctx.lineWidth = 1.3; ctx.fill(); ctx.stroke();
    for (const y of [17, 25, 33]) { ctx.beginPath(); ctx.moveTo(-6, y - 1); ctx.quadraticCurveTo(11, y + 4, 28, y - 1); ctx.stroke(); }
    // Beinstummel hinten unten: geknickte Striche
    ctx.strokeStyle = edge; ctx.lineWidth = 2.6;
    for (const y of [22, 30, 38]) {
      ctx.beginPath(); ctx.moveTo(-12, y - 3); ctx.lineTo(-22, y - 5); ctx.lineTo(-30, y + 1); ctx.stroke();
    }
    // Halsrand
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
