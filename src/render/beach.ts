import { buildBodyPath } from './skins/body';
import { blobGeometry } from './skins/geometry';
import { HEAD_SHAPES } from './skins/head-shapes';

/**
 * The drawn beach of the menus: the play tiles (`mode-scenes.ts`, #2812) and the beach pictures of the card screens (#2881,
 * `ui/components/beach-picture.ts`) paint the same sky, sea, clouds, palms and props from here.
 */
export type Ctx = CanvasRenderingContext2D;
export const INK = '#1d2340';

/** The sky names the kind of match, as in the Play menu: online, alone, or together on one device. */
export type BeachSky = 'online' | 'solo' | 'local';
/** Sky colours, top and bottom; the group's label pill in the Play menu has the same hue (mode-select.css). */
const SKY: Readonly<Record<BeachSky, readonly [string, string]>> = {
  online: ['#4fb4f2', '#c4ebff'],
  solo: ['#ff9d5c', '#ffe3a3'],
  local: ['#3fc7a4', '#cdf5dc'],
};

/** A beach around x = 0. Every length is in scene units; `sand` is the top edge of the sand. */
export interface BeachLayout {
  readonly width: number; readonly height: number; readonly sand: number;
  /** x, y, scale. */
  readonly clouds: readonly (readonly [number, number, number])[];
  /** x, foot, the side it leans to, scale. */
  readonly palms: readonly (readonly [number, number, 1 | -1, number])[];
}

function cloud(c: Ctx, x: number, y: number, k: number): void {
  c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath();
  for (const [dx, dy, r] of [[-14, 0, 8], [-3, -5, 11], [11, -1, 9]] as const) { c.moveTo(x + (dx + r) * k, y + dy * k); c.arc(x + dx * k, y + dy * k, r * k, 0, Math.PI * 2); }
  c.fill();
}

function palm(c: Ctx, x: number, foot: number, dir: 1 | -1, k: number): void {
  c.save(); c.translate(x, foot); c.scale(dir * k, k); c.lineCap = 'round';
  c.strokeStyle = INK; c.lineWidth = 8; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(3, -28, 14, -48); c.stroke();
  c.strokeStyle = '#a8713c'; c.lineWidth = 5; c.stroke();
  c.fillStyle = '#2f9e5b'; c.strokeStyle = INK; c.lineWidth = 1.6; c.lineJoin = 'round';
  for (const a of [-2.9, -2.2, -1.1, -0.35, 0.3]) {
    c.save(); c.translate(14, -48); c.rotate(a);
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(16, -11, 32, 3); c.quadraticCurveTo(15, 1, 0, 0); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }
  c.restore();
}

export function drawBeach(c: Ctx, sky: BeachSky, { width, height, sand, clouds, palms }: BeachLayout): void {
  const half = width / 2, fill = c.createLinearGradient(0, 0, 0, sand);
  fill.addColorStop(0, SKY[sky][0]); fill.addColorStop(1, SKY[sky][1]);
  c.fillStyle = fill; c.fillRect(-half, 0, width, height);
  for (const [x, y, k] of clouds) cloud(c, x, y, k);
  c.fillStyle = '#2fa3c4'; c.fillRect(-half, sand - 11, width, 12);
  c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(-half, sand - 2, width, 2);
  c.fillStyle = '#f6dca0'; c.fillRect(-half, sand, width, height - sand);
  for (const [x, foot, dir, k] of palms) palm(c, x, foot, dir, k);
}

/** A bot: the wobble's own body in sheet metal, with a visor, two lamp eyes and an antenna. */
export function robot(c: Ctx, p: { x: number; foot: number; size: number; side: 0 | 1; lamp: string }): void {
  const g = blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0), dir = p.side === 0 ? 1 : -1;
  c.save(); c.translate(p.x, p.foot); c.scale(p.size, p.size);
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = INK; c.lineWidth = 4;
  c.beginPath(); c.moveTo(g.ux, g.uy - 20); c.lineTo(g.ux - 3 * dir, g.uy - 40); c.stroke();
  c.fillStyle = p.lamp; c.lineWidth = 2.6;
  c.beginPath(); c.arc(g.ux - 3 * dir, g.uy - 43, 6, 0, Math.PI * 2); c.fill(); c.stroke();
  buildBodyPath(c, g, HEAD_SHAPES.bumps);
  c.fillStyle = '#c3ccd8'; c.fill();
  c.save(); c.clip();
  c.fillStyle = '#97a4b5'; c.beginPath(); c.ellipse(6, -14, 42, 20, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(29,35,64,.35)'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(-50, -36); c.quadraticCurveTo(0, -28, 50, -36); c.stroke();
  c.fillStyle = 'rgba(29,35,64,.5)';
  for (const x of [-20, 0, 20]) { c.beginPath(); c.arc(x, -22, 2.4, 0, Math.PI * 2); c.fill(); }
  c.restore();
  buildBodyPath(c, g, HEAD_SHAPES.bumps); c.strokeStyle = INK; c.lineWidth = 2.6; c.stroke();
  const vx = g.ux + 5 * dir, vy = g.uy - 1;
  c.fillStyle = INK; c.beginPath(); c.roundRect(vx - 20, vy - 10, 40, 20, 9); c.fill();
  c.fillStyle = p.lamp;
  for (const x of [-8, 8]) { c.beginPath(); c.arc(vx + x + 2 * dir, vy, 4.6, 0, Math.PI * 2); c.fill(); }
  c.restore();
}

export function globe(c: Ctx, y: number, r: number): void {
  c.save(); c.translate(0, y);
  c.fillStyle = '#1f86d6'; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
  c.save(); c.clip(); c.fillStyle = '#57c26b';
  for (const [x, yy, rx, ry, a] of [[-14, -14, 17, 10, -0.5], [-6, 12, 9, 15, 0.3], [20, -5, 11, 16, 0.4], [22, 24, 10, 6, 0]] as const) { c.beginPath(); c.ellipse(x * r / 40, yy * r / 40, rx * r / 40, ry * r / 40, a, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = 'rgba(255,255,255,.28)'; c.beginPath(); c.ellipse(-r * 0.35, -r * 0.45, r * 0.42, r * 0.24, -0.6, 0, Math.PI * 2); c.fill();
  c.restore();
  c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
  c.restore();
}

export function trophy(c: Ctx, x: number, foot: number, k: number): void {
  c.save(); c.translate(x, foot); c.scale(k, k);
  c.strokeStyle = INK; c.lineJoin = c.lineCap = 'round';
  for (const [w, col] of [[9, INK], [5, '#ffc928']] as const) { c.lineWidth = w; c.strokeStyle = col; c.beginPath(); c.arc(-15, -44, 9, 0.6, 5.2); c.moveTo(22, -50); c.arc(15, -44, 9, -2.1, 2.5); c.stroke(); }
  c.strokeStyle = INK; c.lineWidth = 2.6; c.fillStyle = '#ffc928';
  c.beginPath(); c.moveTo(-18, -58); c.lineTo(18, -58); c.quadraticCurveTo(18, -28, 4, -24); c.lineTo(4, -13); c.lineTo(-4, -13); c.lineTo(-4, -24); c.quadraticCurveTo(-18, -28, -18, -58); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = '#8a5a2b'; c.beginPath(); c.roundRect(-14, -13, 28, 13, 3); c.fill(); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.ellipse(-9, -46, 3, 8, 0.1, 0, Math.PI * 2); c.fill();
  c.restore();
}
