import { PALETTES } from '../../data/colors';
import type { FaceKind } from './face';
import type { EyeStyle, PartFrame } from './types';

type Ctx = CanvasRenderingContext2D;
const INK = '#241a14', WHITE = '#fff8ee';
const TAU = Math.PI * 2;

function stroke(ctx: Ctx, color: string, width: number): void {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
}

/** Gold as the base differs from all four named variants. */
const BASE = { fill: PALETTES.Gold.base, edge: PALETTES.Gold.line };
function colors(f: PartFrame): { fill: string; edge: string } {
  return f.tint ?? BASE;
}
/** Lid and rim of the narrow eyes: the gold edge blends into orange and yellow bodies, so gold gets ink. */
const rim = (f: PartFrame): string => f.tint?.edge ?? INK;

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
  // Register the raster contour to facing as well as its gaze. Canvas ellipse
  // tessellation is not pixel-symmetric when the same path is merely redrawn.
  ctx.save(); ctx.scale(f.facing, 1); gx *= f.facing; side *= f.facing;
  const c = colors(f), ry = kind === 'jump' ? 6.4 : kind === 'lost' ? 4.5 : 5.7;
  // Even when cheering, the round white eye shape with its coloured arc stays visible.
  ctx.beginPath(); ctx.ellipse(0, 0, 6.1, ry, 0, 0, TAU); ctx.fillStyle = WHITE; ctx.fill();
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
  ctx.restore();
}

function cat(ctx: Ctx, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void {
  const c = colors(f), top = kind === 'jump' ? -6 : kind === 'smash' ? -1 : kind === 'lost' ? -2 : -4;
  ctx.beginPath(); ctx.moveTo(-6, 1); ctx.quadraticCurveTo(0, top, 6, 1); ctx.quadraticCurveTo(0, 6, -6, 1);
  ctx.fillStyle = WHITE; ctx.fill(); stroke(ctx, rim(f), 1.3);
  ctx.save(); ctx.clip();
  if (kind === 'cheer') {
    ctx.beginPath(); ctx.moveTo(-5, 2); ctx.quadraticCurveTo(0, -2, 5, 2); stroke(ctx, c.fill, 3);
    ctx.beginPath(); ctx.moveTo(-5, 3); ctx.quadraticCurveTo(0, 0, 5, 3); stroke(ctx, INK, 1.1);
  } else {
    ctx.beginPath(); ctx.ellipse(gx, 1 + gy, 3.2, 4.8, 0, 0, TAU); ctx.fillStyle = c.fill; ctx.fill();
    ctx.beginPath(); ctx.ellipse(gx, 1 + gy, 0.85, 3.7, 0, 0, TAU); ctx.fillStyle = INK; ctx.fill();
    ctx.beginPath(); ctx.arc(gx + 1, gy, 0.7, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
  }
  ctx.restore();
  // Pointed outer eye corners keep the cat look even when cheering.
  ctx.beginPath(); ctx.moveTo(side * 4, 0); ctx.lineTo(side * 7.5, -2); ctx.lineTo(side * 6, 2); stroke(ctx, rim(f), 1.3);
  brow(ctx, kind, side, f.palette.line);
}

function button(ctx: Ctx, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void {
  const c = colors(f), ry = kind === 'jump' ? 5.8 : kind === 'lost' ? 4 : 4.9;
  ctx.beginPath(); ctx.ellipse(0, 0, 5.1, ry, 0, 0, TAU); ctx.fillStyle = c.fill; ctx.fill(); stroke(ctx, c.edge, 1.5);
  ctx.beginPath(); ctx.ellipse(0, 0, 3.8, ry - 1.2, 0, 0, TAU); stroke(ctx, c.edge, 0.7);
  if (kind === 'cheer') {
    ctx.beginPath(); ctx.moveTo(-2.8, 1); ctx.quadraticCurveTo(0, -3, 2.8, 1); stroke(ctx, INK, 1.2);
    for (const x of [-1.7, 1.7]) { ctx.beginPath(); ctx.arc(x, 2.3, 0.75, 0, TAU); ctx.fillStyle = INK; ctx.fill(); }
  } else {
    // The four buttonholes and the thread move with the gaze.
    const x = gx * 0.65, y = gy * 0.65;
    for (const dx of [-1.4, 1.4]) for (const dy of [-1.3, 1.3]) {
      ctx.beginPath(); ctx.arc(x + dx, y + dy, 0.8, 0, TAU); ctx.fillStyle = INK; ctx.fill();
    }
    ctx.beginPath(); ctx.moveTo(x - 1.4, y - 1.3); ctx.lineTo(x + 1.4, y + 1.3);
    ctx.moveTo(x + 1.4, y - 1.3); ctx.lineTo(x - 1.4, y + 1.3); stroke(ctx, INK, 0.65);
  }
  brow(ctx, kind, side, f.palette.line);
}

function sleepy(ctx: Ctx, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void {
  const c = colors(f), ry = kind === 'jump' ? 3.8 : kind === 'smash' ? 1.8 : kind === 'lost' ? 1.6 : 2.5;
  if (kind === 'cheer') {
    // Closed, flat lids instead of the open jump eyes of other styles.
    ctx.beginPath(); ctx.moveTo(-5.5, 1); ctx.quadraticCurveTo(0, -1, 5.5, 1); stroke(ctx, c.fill, 3);
    ctx.beginPath(); ctx.moveTo(-5.5, 2); ctx.quadraticCurveTo(0, 0, 5.5, 2); stroke(ctx, INK, 1.1);
  } else {
    ctx.beginPath(); ctx.ellipse(0, 2, 6.1, ry, 0, 0, TAU); ctx.fillStyle = WHITE; ctx.fill(); stroke(ctx, rim(f), 1);
    ctx.save(); ctx.clip();
    ctx.beginPath(); ctx.ellipse(gx, 2 + gy * 0.5, 2.9, ry + 1, 0, 0, TAU); ctx.fillStyle = c.fill; ctx.fill();
    ctx.beginPath(); ctx.ellipse(gx, 2 + gy * 0.5, 1, ry, 0, 0, TAU); ctx.fillStyle = INK; ctx.fill();
    ctx.restore();
    // Straight heavy upper lids stay visible on jump and smash.
    ctx.beginPath(); ctx.moveTo(-6, 2 - ry * 0.45); ctx.quadraticCurveTo(0, 2 - ry * 0.15, 6, 2 - ry * 0.45); stroke(ctx, c.fill, 2.1);
    ctx.beginPath(); ctx.moveTo(-6, 1 - ry * 0.45); ctx.quadraticCurveTo(0, 1 - ry * 0.15, 6, 1 - ry * 0.45); stroke(ctx, rim(f), 1);
  }
  ctx.beginPath(); ctx.moveTo(side * 5.5, 1); ctx.quadraticCurveTo(side * 7, 1, side * 7, 3); stroke(ctx, rim(f), 1.1);
  brow(ctx, kind, side, f.palette.line);
}

/** Cyclops: one large eye in the centre (`single`), eyebrow as one continuous arc. */
function cyclops(ctx: Ctx, kind: FaceKind, _side: number, gx: number, gy: number, f: PartFrame): void {
  // As with the round eye: register contour and gaze to facing (raster mirror symmetry).
  ctx.save(); ctx.scale(f.facing, 1); gx *= f.facing;
  const c = colors(f), rx = 10.5, ry = kind === 'jump' ? 7.8 : kind === 'lost' ? 5.6 : 6.9, ink = f.palette.line;
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU); ctx.fillStyle = WHITE; ctx.fill();
  stroke(ctx, c.edge, 1.2);
  ctx.save(); ctx.clip();
  if (kind === 'cheer') {
    // Closed, laughing eye: wide colour arc with a lid line; the shape stays one large eye.
    ctx.beginPath(); ctx.moveTo(-7.5, 3); ctx.quadraticCurveTo(0, -5, 7.5, 3); stroke(ctx, c.fill, 4);
    ctx.beginPath(); ctx.moveTo(-7, 4); ctx.quadraticCurveTo(0, -3, 7, 4); stroke(ctx, INK, 1.4);
  } else {
    const iy = gy + (kind === 'lost' ? 1 : 0), ir = kind === 'jump' ? 6.2 : 5.2;
    ctx.beginPath(); ctx.ellipse(gx, iy, ir, ir, 0, 0, TAU); ctx.fillStyle = c.fill; ctx.fill(); stroke(ctx, c.edge, 0.9);
    ctx.beginPath(); ctx.ellipse(gx, gy, 2.4, kind === 'jump' ? 3.8 : 2.9, 0, 0, TAU); ctx.fillStyle = INK; ctx.fill();
    ctx.beginPath(); ctx.arc(gx + 1.4, gy - 2, 1.3, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
    if (kind === 'smash') {
      ctx.beginPath(); ctx.moveTo(-11, -8); ctx.lineTo(11, -8); ctx.lineTo(11, -2); ctx.lineTo(-11, 0); ctx.closePath();
      ctx.fillStyle = f.palette.patch; ctx.fill();
    }
  }
  ctx.restore();
  // A single brow above the eye; dropped when cheering, as in the other styles.
  ctx.beginPath();
  switch (kind) {
    case 'neutral': ctx.moveTo(-8, -7); ctx.quadraticCurveTo(0, -11, 8, -7); break;
    case 'jump': ctx.moveTo(-8, -8); ctx.quadraticCurveTo(0, -11.5, 8, -8); break;
    case 'smash': ctx.moveTo(-9, -6); ctx.lineTo(0, -4); ctx.lineTo(9, -6); break;
    case 'lost': ctx.moveTo(-8, -5); ctx.quadraticCurveTo(0, -10, 8, -6); break;
    case 'cheer': ctx.restore(); return;
  }
  stroke(ctx, ink, 1.6);
  ctx.restore();
}

const CHARCOAL = { fill: '#282c31', edge: '#101419' };

/** Irregular charcoal lumps, with faceted highlights instead of coloured irises. */
function charcoal(ctx: Ctx, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void {
  ctx.save(); ctx.scale(f.facing, 1); gx *= f.facing;
  const c = f.tint ?? CHARCOAL;
  const height = kind === 'jump' ? 1.12 : kind === 'lost' ? 0.8 : kind === 'smash' ? 0.9 : 1;
  ctx.translate(gx * 0.5, gy * 0.5); ctx.scale(1, height);
  ctx.beginPath(); ctx.moveTo(-5, -2); ctx.lineTo(-3, -5); ctx.lineTo(2, -4.5); ctx.lineTo(5, -1);
  ctx.lineTo(4, 3); ctx.lineTo(0, 5); ctx.lineTo(-4, 3); ctx.closePath(); ctx.fillStyle = c.fill; ctx.fill(); stroke(ctx, c.edge, 1);
  ctx.beginPath(); ctx.moveTo(-3, -2); ctx.lineTo(0, -3); ctx.lineTo(2, -1); ctx.lineTo(-1, 0); ctx.closePath(); ctx.fillStyle = '#58616b'; ctx.fill();
  if (kind === 'cheer') {
    ctx.beginPath(); ctx.moveTo(-3, 2); ctx.quadraticCurveTo(0, -2, 3, 2); stroke(ctx, '#dce4eb', 1.2);
  } else if (kind === 'smash') {
    ctx.beginPath(); ctx.moveTo(-4, -3); ctx.lineTo(4, -side * 2); stroke(ctx, c.edge, 2);
  } else if (kind === 'lost') {
    ctx.beginPath(); ctx.moveTo(-3, 2); ctx.quadraticCurveTo(0, 0, 3, 2); stroke(ctx, '#8996a1', 0.9);
  }
  ctx.restore();
}

/** Googly eyes: white dome with a coloured rim, loose black pupil. The pupil follows the gaze and slides per expression (jump: down, smash: front top, lost: cross-eyed down, cheer: top outer). */
function googly(ctx: Ctx, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void {
  // As with the round eye: register contour and gaze to facing (raster mirror symmetry); +x = facing side.
  ctx.save(); ctx.scale(f.facing, 1); gx *= f.facing; side *= f.facing;
  const c = colors(f), r = kind === 'jump' ? 7.2 : 6.6;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = WHITE; ctx.fill();
  ctx.save(); ctx.clip();
  const [px, py] = kind === 'jump' ? [gx * 0.6, 3.3]
    : kind === 'smash' ? [2.8, -2]
    : kind === 'lost' ? [-side * 2.2, 2.9]
    : kind === 'cheer' ? [side * 1.4, -3.1]
    : [gx * 1.6, gy * 1.6 + 0.6];
  ctx.beginPath(); ctx.arc(px, py, 3.4, 0, TAU); ctx.fillStyle = INK; ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); stroke(ctx, c.fill, 2);
  ctx.beginPath(); ctx.arc(0, 0, r + 1.1, 0, TAU); stroke(ctx, c.edge, 0.7);
  // The shine on the plastic dome stays fixed; the pupil wobbles below it.
  ctx.beginPath(); ctx.arc(-2.6, -3, 1.1, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
  // No brow: it would sit on the rim; the loose pupil carries the expression.
  ctx.restore();
}

const CANDY = { fill: '#e0383e', edge: '#bf262c' };

/** Glossy round red sweets, with a different candy contour/lid for each expression. */
function candy(ctx: Ctx, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void {
  ctx.save(); ctx.scale(f.facing, 1); gx *= f.facing; side *= f.facing;
  const c = f.tint ?? CANDY;
  const ry = kind === 'jump' ? 6.2 : kind === 'lost' ? 4 : kind === 'smash' ? 4.7 : 5;
  ctx.translate(gx * 0.5, gy * 0.5);
  ctx.beginPath(); ctx.ellipse(0, 0, 5, ry, 0, 0, TAU); ctx.fillStyle = c.fill; ctx.fill(); stroke(ctx, c.edge, 1.2);
  if (kind === 'cheer') {
    ctx.beginPath(); ctx.moveTo(-3, 1); ctx.quadraticCurveTo(0, -3, 3, 1); stroke(ctx, '#fffaf2', 1.8);
  } else {
    ctx.beginPath(); ctx.ellipse(-1.5, -ry * 0.4, 1.3, 0.9, -0.5, 0, TAU); ctx.fillStyle = '#fffaf2'; ctx.fill();
    if (kind === 'smash') {
      ctx.beginPath(); ctx.moveTo(-4, -4 - side); ctx.lineTo(4, -4 + side); stroke(ctx, c.edge, 2);
    } else if (kind === 'lost') {
      ctx.beginPath(); ctx.moveTo(-3, 2); ctx.quadraticCurveTo(0, 0, 3, 2); stroke(ctx, c.edge, 1);
    }
  }
  ctx.restore();
}

/** Novelty eyes: white shape in a dark outline that shows on every body colour, coloured iris and
 * dark pupil as in the round eyes (`square` for the pixel eyes). The iris tracks the gaze and closes into a coloured arc during a cheer. */
function shapedEye(id: string, outline: (ctx: Ctx) => void, square = false): EyeStyle {
  const disc = (ctx: Ctx, r: number): void => { ctx.beginPath(); if (square) ctx.rect(-r, -r, 2 * r, 2 * r); else ctx.arc(0, 0, r, 0, TAU); };
  return {
    id, swatch: BASE.fill,
    draw(ctx, kind, side, gx, gy, f) {
      const c = colors(f);
      ctx.save(); ctx.scale(f.facing, 1);
      ctx.save(); ctx.translate(0, -1.2); brow(ctx, kind, side * f.facing, f.tint?.edge ?? f.palette.line); ctx.restore();
      ctx.scale(1, kind === 'jump' ? 1.1 : kind === 'lost' ? 0.76 : kind === 'smash' ? 0.88 : 1);
      ctx.beginPath(); outline(ctx); ctx.closePath();
      ctx.fillStyle = WHITE; ctx.fill();
      ctx.save(); ctx.clip();
      if (kind === 'cheer') {
        ctx.beginPath(); ctx.moveTo(-4.2, 1); ctx.quadraticCurveTo(0, -4.6, 4.2, 1); stroke(ctx, c.fill, 3);
        ctx.beginPath(); ctx.moveTo(-3.6, 2); ctx.quadraticCurveTo(0, -2.6, 3.6, 2); stroke(ctx, INK, 1.4);
      } else {
        ctx.translate(gx * f.facing * 0.8, gy * 0.8);
        disc(ctx, 3.9); ctx.fillStyle = c.fill; ctx.fill(); stroke(ctx, rim(f), 0.6);
        disc(ctx, 1.9); ctx.fillStyle = INK; ctx.fill();
        ctx.beginPath(); ctx.arc(1, -1.5, 1, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
      }
      ctx.restore();
      ctx.beginPath(); outline(ctx); ctx.closePath(); stroke(ctx, INK, 1.3);
      ctx.restore();
    },
  };
}

const stareyes = shapedEye('stareyes', ctx => {
  ctx.moveTo(0, -7.6); ctx.lineTo(2.6, -3.3); ctx.lineTo(7.4, -2.3);
  ctx.lineTo(4.2, 1.5); ctx.lineTo(4.7, 6.5); ctx.lineTo(0, 4.5);
  ctx.lineTo(-4.7, 6.5); ctx.lineTo(-4.2, 1.5); ctx.lineTo(-7.4, -2.3); ctx.lineTo(-2.6, -3.3);
});

const hearteyes = shapedEye('hearteyes', ctx => {
  ctx.moveTo(0, 7);
  ctx.bezierCurveTo(-13.6, -1.8, -5.2, -10.6, 0, -4.4);
  ctx.bezierCurveTo(5.2, -10.6, 13.6, -1.8, 0, 7);
});

const pixeleyes = shapedEye('pixeleyes', ctx => {
  ctx.moveTo(-4.4, -6.2); ctx.lineTo(4.4, -6.2); ctx.lineTo(4.4, -4);
  ctx.lineTo(6.6, -4); ctx.lineTo(6.6, 4); ctx.lineTo(4.4, 4); ctx.lineTo(4.4, 6.2);
  ctx.lineTo(-4.4, 6.2); ctx.lineTo(-4.4, 4); ctx.lineTo(-6.6, 4); ctx.lineTo(-6.6, -4); ctx.lineTo(-4.4, -4);
}, true);

const LAMP = { fill: '#19cfe8', edge: '#1d2340' };

/** Robot lamps: bright cyan light in a dark round housing. The light changes its shape with the expression; no glow, no brow. */
function lamp(ctx: Ctx, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void {
  ctx.save(); ctx.scale(f.facing, 1); gx *= f.facing; side *= f.facing;
  const c = f.tint ?? LAMP;
  ctx.beginPath(); ctx.arc(0, 0, 7.2, 0, TAU); ctx.fillStyle = c.edge; ctx.fill(); stroke(ctx, '#dfe7f6', 1.3);
  if (kind === 'cheer') {
    ctx.beginPath(); ctx.moveTo(-4, 2); ctx.quadraticCurveTo(0, -5.5, 4, 2); stroke(ctx, c.fill, 2.8);
    ctx.beginPath(); ctx.moveTo(-3.6, 1.4); ctx.quadraticCurveTo(0, -5, 3.6, 1.4); stroke(ctx, '#eafcff', 0.9);
  } else {
    const r = kind === 'jump' ? 5.8 : 5;
    ctx.save(); ctx.beginPath();
    // the housing cuts the light: a slanted lid on a smash, a low half lamp on a lost point
    if (kind === 'smash') { ctx.moveTo(-7, side > 0 ? -4.5 : 0.5); ctx.lineTo(7, side > 0 ? 0.5 : -4.5); ctx.lineTo(7, 7); ctx.lineTo(-7, 7); ctx.closePath(); }
    else ctx.rect(-7, kind === 'lost' ? 0 : -7, 14, 14);
    ctx.clip();
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = c.fill; ctx.fill();
    ctx.beginPath(); ctx.arc(gx * 0.7, gy * 0.7, r * 0.62, 0, TAU); ctx.fillStyle = '#8ff6ff'; ctx.fill();
    ctx.beginPath(); ctx.arc(gx * 0.9, gy * 0.9 + (kind === 'lost' ? 1.8 : 0), r * 0.32, 0, TAU); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

const ALIEN = { fill: INK, edge: '#b9f59a' };

/** Alien eyes: big black almonds that lean outward, with a light rim and two reflections that follow the gaze. No brow; the lids show the expression. */
function almond(ctx: Ctx, kind: FaceKind, side: number, gx: number, gy: number, f: PartFrame): void {
  ctx.save(); ctx.scale(f.facing, 1); gx *= f.facing; side *= f.facing;
  const c = f.tint ?? ALIEN;
  ctx.translate(side * 0.6, -0.4); ctx.rotate(kind === 'lost' || kind === 'smash' ? 0 : side * 0.42);
  const ry = kind === 'jump' ? 9 : 8.2;
  ctx.beginPath();
  if (kind === 'cheer') { ctx.moveTo(-6.6, 4.6); ctx.bezierCurveTo(-7, -11, 7, -11, 6.6, 4.6); ctx.quadraticCurveTo(0, -1.4, -6.6, 4.6); }
  else if (kind === 'lost') { ctx.moveTo(-6.4, -1); ctx.quadraticCurveTo(0, -4, 6.4, -1); ctx.bezierCurveTo(6.4, 9, -6.4, 9, -6.4, -1); }
  else if (kind === 'smash') { ctx.moveTo(-side * 6.4, 0.6); ctx.lineTo(side * 7, -5.4); ctx.bezierCurveTo(side * 9, 6, -side * 3, 10.5, -side * 6.4, 0.6); }
  else { ctx.moveTo(0, -ry); ctx.bezierCurveTo(8.4, -ry * 0.7, 7.6, ry * 0.8, 0, ry); ctx.bezierCurveTo(-7.6, ry * 0.8, -8.4, -ry * 0.7, 0, -ry); }
  ctx.closePath(); ctx.fillStyle = c.fill; ctx.fill(); stroke(ctx, c.edge, 1.5);
  if (kind !== 'lost' && kind !== 'smash') ctx.rotate(-side * 0.42);
  const y = kind === 'cheer' ? -3.4 : kind === 'lost' || kind === 'smash' ? 1.2 : -2.6;
  ctx.beginPath(); ctx.arc(gx * 0.8 + 1, gy * 0.5 + y, 2, 0, TAU); ctx.fillStyle = '#ffffff'; ctx.fill();
  if (kind === 'neutral' || kind === 'jump') { ctx.beginPath(); ctx.arc(gx * 0.8 - 1.6, gy * 0.5 + y + 4.4, 1, 0, TAU); ctx.fillStyle = c.edge; ctx.fill(); }
  ctx.restore();
}

export const EYE_STYLES: Record<string, EyeStyle> = {
  alieneyes: { id: 'alieneyes', swatch: ALIEN.fill, draw: almond },
  roboteyes: { id: 'roboteyes', swatch: LAMP.fill, draw: lamp },
  stareyes, hearteyes, pixeleyes,
  candyeyes: { id: 'candyeyes', swatch: CANDY.fill, draw: candy },
  charcoaleyes: { id: 'charcoaleyes', swatch: CHARCOAL.fill, draw: charcoal },
  roundeyes: { id: 'roundeyes', swatch: BASE.fill, draw: round },
  cateyes: { id: 'cateyes', swatch: BASE.fill, draw: cat },
  buttoneyes: { id: 'buttoneyes', swatch: BASE.fill, draw: button },
  sleepyeyes: { id: 'sleepyeyes', swatch: BASE.fill, draw: sleepy },
  cyclops: { id: 'cyclops', swatch: BASE.fill, single: true, draw: cyclops },
  googlyeyes: { id: 'googlyeyes', swatch: BASE.fill, draw: googly },
};
