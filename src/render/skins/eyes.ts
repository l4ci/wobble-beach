import { PALETTES } from '../../data/colors';
import type { FaceKind } from '../../game/faces';
import type { EyeStyle, PartFrame } from './types';

type Ctx = CanvasRenderingContext2D;
const INK = '#241a14';
const TAU = Math.PI * 2;

function stroke(ctx: Ctx, color: string, width: number): void {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
}

/** Gold als Basis unterscheidet sich von allen vier benannten Varianten. */
function colors(f: PartFrame): { fill: string; edge: string } {
  return f.tint ?? { fill: PALETTES.Gold.base, edge: PALETTES.Gold.line };
}

function brow(ctx: Ctx, kind: FaceKind, side: number, ink: string): void {
  ctx.beginPath();
  switch (kind) {
    case 'neutral': ctx.moveTo(-5, -7); ctx.quadraticCurveTo(0, -9, 5, -7); break;
    case 'jump': ctx.moveTo(-5, -8); ctx.quadraticCurveTo(0, -10, 5, -8); break;
    case 'smash': ctx.moveTo(side * 6, -7); ctx.lineTo(-side * 5, -4); break;
    case 'lost': ctx.moveTo(side * 5, -5); ctx.quadraticCurveTo(0, -9, -side * 5, -8); break;
    case 'cheer': return;
  }
  stroke(ctx, ink, 1.4);
}

function round(ctx: Ctx, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void {
  const c = colors(f), ry = kind === 'jump' ? 6.4 : kind === 'lost' ? 4.5 : 5.7;
  // Auch beim Jubel bleibt die runde weiße Augenform mit farbigem Bogen sichtbar.
  ctx.beginPath(); ctx.ellipse(0, 0, 6.1, ry, 0, 0, TAU); ctx.fillStyle = '#fff8ee'; ctx.fill();
  stroke(ctx, c.edge, 1);
  ctx.save(); ctx.clip();
  if (kind === 'cheer') {
    ctx.beginPath(); ctx.moveTo(-4.5, 2); ctx.quadraticCurveTo(0, -4, 4.5, 2); stroke(ctx, c.fill, 3);
    ctx.beginPath(); ctx.moveTo(-4, 3); ctx.quadraticCurveTo(0, -2, 4, 3); stroke(ctx, INK, 1.2);
  } else {
    ctx.beginPath(); ctx.ellipse(gx, gy + (kind === 'lost' ? 1 : 0), 3.9, kind === 'jump' ? 4.7 : 4, 0, 0, TAU);
    ctx.fillStyle = c.fill; ctx.fill(); stroke(ctx, c.edge, 0.8);
    ctx.beginPath(); ctx.ellipse(gx, gy, 1.8, kind === 'jump' ? 2.7 : 2.2, 0, 0, TAU); ctx.fillStyle = INK; ctx.fill();
    ctx.beginPath(); ctx.arc(gx + 1, gy - 1.7, 1, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
    if (kind === 'smash') {
      ctx.beginPath(); ctx.moveTo(-7, -7); ctx.lineTo(7, -7); ctx.lineTo(7, side > 0 ? -3 : 0); ctx.lineTo(-7, side > 0 ? 0 : -3); ctx.closePath();
      ctx.fillStyle = f.palette.patch; ctx.fill();
    }
  }
  ctx.restore();
  brow(ctx, kind, side, f.palette.line);
}

export const EYE_STYLES: Record<string, EyeStyle> = {
  roundeyes: { id: 'roundeyes', draw: round },
};
