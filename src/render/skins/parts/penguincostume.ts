import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#262a35', EDGE = '#555c6e', FLIPPER = '#4a5468', FLIPPER_EDGE = '#c3cad8', BELLY = '#fbfaf6', BELLY_EDGE = '#b9bcc4', FEET = '#f59a23', FEET_EDGE = '#a35a0c';

/**
 * Winter penguin costume: black suit with a white belly offset to the facing side (`facing`, +x = front), one folded,
 * light-edged wing at the back and one at the front, two orange feet below. The neck edge stays below the face;
 * the pattern follows the facing so both sides are mirror images.
 */
export const penguincostume: SkinPart = {
  id: 'penguincostume', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // White belly
    ctx.beginPath(); ctx.ellipse(7, 22, 21, 20.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = BELLY; ctx.strokeStyle = BELLY_EDGE; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    // Folded wings: lighter than the suit and light-edged so they stand out; whole at the back, at the belly edge at the front
    ctx.fillStyle = FLIPPER; ctx.strokeStyle = FLIPPER_EDGE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-23, 3); ctx.quadraticCurveTo(-36, 16, -31, 33); ctx.quadraticCurveTo(-20, 23, -16, 7); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(25, 6); ctx.quadraticCurveTo(35, 17, 33, 31); ctx.quadraticCurveTo(25, 23, 22, 9); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Feet
    ctx.fillStyle = FEET; ctx.strokeStyle = FEET_EDGE;
    for (const x of [-8, 14]) { ctx.beginPath(); ctx.ellipse(x, 39.5, 8, 3.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    // Neck edge
    ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
