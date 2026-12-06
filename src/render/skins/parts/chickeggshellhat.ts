import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const SHELL = '#fbf6ea', SHELL_EDGE = '#a89c84', SPOT = '#e6dcc4';
const CHICK = '#ffd93b', CHICK_EDGE = '#b88a10', BEAK = '#f58a22', BEAK_EDGE = '#a9440b', EYE = '#2a1f14';

/**
 * Easter chick in an egg: the lower half of a cracked eggshell sits on the head like a cap (lower edge follows the
 * curve of the head), with a yellow chick inside, beak and eye toward the view direction (+x on side 0, −x on
 * side 1 via `PartFrame.facing`). The eyes stay clear.
 */
export const chickeggshellhat: SkinPart = {
  id: 'chickeggshellhat',
  anchor: 'head-top', swatch: CHICK,
  draw(ctx, f) {
    const shell = f.tint?.fill ?? SHELL, shellEdge = f.tint?.edge ?? SHELL_EDGE;
    beginHat(ctx, f, true, 1.6);
    // chick: body, tuft, wing
    ctx.beginPath(); ctx.arc(1, -17, 11, 0, Math.PI * 2); fillStroke(ctx, CHICK, CHICK_EDGE);
    ctx.lineWidth = 1.2; ctx.strokeStyle = CHICK_EDGE;
    ctx.beginPath(); ctx.moveTo(-1, -27); ctx.quadraticCurveTo(-3, -33, 1, -34); ctx.moveTo(1, -28); ctx.quadraticCurveTo(3, -33, 6, -32); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-8, -14); ctx.quadraticCurveTo(-12, -18, -10, -22); ctx.stroke();
    // beak and eye at the front
    ctx.beginPath(); ctx.moveTo(10, -20); ctx.lineTo(17, -17.5); ctx.lineTo(10, -14.5); ctx.closePath();
    fillStroke(ctx, BEAK, BEAK_EDGE);
    ctx.fillStyle = EYE; ctx.beginPath(); ctx.arc(6, -21, 1.6, 0, Math.PI * 2); ctx.fill();
    // eggshell with jagged broken edge; the lower edge sits on the head
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-21, 10);
    ctx.quadraticCurveTo(-23, -2, -18, -10);
    for (const [x, y] of [[-13, -5], [-8, -12], [-3, -6], [2, -12], [7, -6], [12, -12], [17, -6], [19, -10]] as const) ctx.lineTo(x, y);
    ctx.quadraticCurveTo(24, -2, 22, 9);
    ctx.quadraticCurveTo(0, 15, -21, 10); ctx.closePath();
    fillStroke(ctx, shell, shellEdge);
    // speckles on the shell
    ctx.fillStyle = SPOT;
    for (const [x, y, r] of [[-12, 3, 2.2], [-3, 7, 1.6], [9, 2, 2], [15, 7, 1.4], [-17, -2, 1.4]] as const) {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },
};
