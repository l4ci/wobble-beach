import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#5cb34a', EDGE = '#265a1c', BELLY = '#d8eb9c', BELLY_EDGE = '#93b04e', SPOT = '#3f8a32';

/** Rückenflecken: [x, y, Radius], alle hinter dem Bauch. */
const SPOTS = [[-26, 10, 4.2], [-15, 4, 2.8], [-33, 24, 3.4], [-20, 20, 2.6], [-28, 36, 2.8]] as const;

/**
 * Froschkostüm: grüner Anzug mit blass gelbgrünem Bauch zur Blickseite (`facing`, +x = vorne) und dunkleren Flecken auf
 * dem Rücken; der Anzug folgt der Körperkontur. Der Halsrand bleibt unter dem Gesicht.
 */
export const frogbody: SkinPart = {
  id: 'frogbody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Flecken auf dem Rücken
    ctx.fillStyle = SPOT;
    for (const [x, y, r] of SPOTS) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    // Heller Bauch, zur Blickseite versetzt
    ctx.beginPath(); ctx.ellipse(11, 25, 21, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = BELLY; ctx.strokeStyle = BELLY_EDGE; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    // Halsrand
    ctx.strokeStyle = edge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
