import { PALETTES, paletteFor, type ColorName, type Palette } from '../data/colors';
import { itemById, normSkinRef } from '../data/items';
import { DEFAULT_BALL } from '../config/balls';
import type { FaceKind } from '../config/face-kind';
import type { SkinRef } from '../config/types';
import { drawBall } from './ball';
import { BALL_STYLES } from './ball-styles';
import { roundPostGradient } from './net';
import { buildBodyPath } from './skins/body';
import { frontEyeCenter } from './skins/face';
import { drawFigure } from './skins/figure';
import { anchorFrames, blobGeometry } from './skins/geometry';
import { HEAD_SHAPES } from './skins/head-shapes';
import { loadSkinParts, resolveSkin } from './skins/registry';

/**
 * The small pictures of the play tiles (#2812): one beach scene per mode, painted once with the game's own wobble and ball
 * renderer. The module loads when the Play screen opens, never with the first screen.
 *
 * A scene is `SCENE_WIDTH` x 100 units around x = 0 and the tile crops it with `object-fit: cover`: everything that tells the
 * mode apart stays within 100 units of the middle, the rest is beach that only a wide tile shows.
 */
export type ModeSceneId = 'online' | 'ranked' | 'friend' | 'bot' | 'bots' | 'career' | '2p' | 'tournament';

/** What the career scene shows: the item that marks the next opponent, on a body of this fill. */
export interface SceneLook { readonly item: string; readonly fill: string }

export const SCENE_WIDTH = 850, SCENE_HEIGHT = 100;
/** Canvas pixels per unit: about three per CSS pixel at the tile's size. */
const PIXELS = 1.44;
/** Foot line of the figures and the top of the sand. */
const FEET = 90, SAND = 76;
const INK = '#1d2340';

type Ctx = CanvasRenderingContext2D;
type Accent = 'online' | 'solo' | 'local';
/** Sky of each group, top and bottom; the group's label pill has the same hue (mode-select.css). */
const SKY: Readonly<Record<Accent, readonly [string, string]>> = {
  online: ['#4fb4f2', '#c4ebff'],
  solo: ['#ff9d5c', '#ffe3a3'],
  local: ['#3fc7a4', '#cdf5dc'],
};

interface Pose { x: number; y?: number; size: number; side: 0 | 1; color?: ColorName; palette?: Palette; skin?: SkinRef; face?: FaceKind; wob?: number; sway?: number; gaze?: number }

const PLAIN: SkinRef = { id: 'bumps', parts: [] };
const CROWNED: SkinRef = { id: 'bumps', parts: ['crown'] };

function footShadow(c: Ctx, x: number, rx: number): void {
  c.fillStyle = 'rgba(90,60,20,.22)';
  c.beginPath(); c.ellipse(x, FEET + 1, rx, 3.4, 0, 0, Math.PI * 2); c.fill();
}

const geometry = (p: Pose) => blobGeometry({ wob: p.wob ?? 0, wobT: 0, sway: p.sway ?? 0, shrinkT: 0 }, 0, 0);

function wobble(c: Ctx, p: Pose): void {
  const g = geometry(p), palette = p.palette ?? PALETTES[p.color ?? 'Orange'], skin = resolveSkin(p.skin ?? PLAIN), face = p.face ?? 'neutral';
  const frames = anchorFrames(g, 0, 0, p.side, palette, p.gaze ?? (p.side === 0 ? 0 : Math.PI), face);
  frames['eye-line'].frontEye = frontEyeCenter(skin.eyes);
  c.save(); c.translate(p.x, p.y ?? FEET); c.scale(p.size, p.size);
  drawFigure(c, { g, x: 0, y: 0, palette, frames, skin, face, bodyStyle: { kind: 'shaded' } });
  c.restore();
}

/** A bot: the wobble's own body in sheet metal, with a visor, two lamp eyes and an antenna. */
function robot(c: Ctx, p: Pose & { lamp: string }): void {
  const g = geometry(p), dir = p.side === 0 ? 1 : -1;
  c.save(); c.translate(p.x, p.y ?? FEET); c.scale(p.size, p.size);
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

/** The ball at rest size: the renderer's shading is laid out for a match-size ball, so it is drawn big and scaled. */
function ball(c: Ctx, x: number, y: number, r: number, ang = 0.4): void {
  c.save(); c.translate(x, y); c.scale(r / 24, r / 24);
  drawBall(c, { x: 0, y: 0, ang, vx: 0, vy: 0, lastHitBy: -1, grounded: false }, 24, null, BALL_STYLES[DEFAULT_BALL]);
  c.restore();
}

function net(c: Ctx, top = 40): void {
  footShadow(c, 0, 9);
  c.fillStyle = roundPostGradient(c, 0, 3.5, ['#5f6670', '#e4e8ec', '#aeb5bd', '#545a62']);
  c.strokeStyle = INK; c.lineWidth = 1.6;
  c.beginPath(); c.roundRect(-3.5, top, 7, FEET - top, 2); c.fill(); c.stroke();
  c.fillStyle = '#e63946'; c.fillRect(-3.5, top + 5, 7, 3);
}

function cloud(c: Ctx, x: number, y: number, k: number): void {
  c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath();
  for (const [dx, dy, r] of [[-14, 0, 8], [-3, -5, 11], [11, -1, 9]] as const) { c.moveTo(x + (dx + r) * k, y + dy * k); c.arc(x + dx * k, y + dy * k, r * k, 0, Math.PI * 2); }
  c.fill();
}

function palm(c: Ctx, x: number, dir: 1 | -1, k: number): void {
  c.save(); c.translate(x, SAND + 6); c.scale(dir * k, k); c.lineCap = 'round';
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

function beach(c: Ctx, accent: Accent): void {
  const half = SCENE_WIDTH / 2, sky = c.createLinearGradient(0, 0, 0, SAND);
  sky.addColorStop(0, SKY[accent][0]); sky.addColorStop(1, SKY[accent][1]);
  c.fillStyle = sky; c.fillRect(-half, 0, SCENE_WIDTH, SCENE_HEIGHT);
  for (const [x, y, k] of [[-150, 26, 1.1], [-84, 15, 0.7], [90, 18, 0.8], [172, 30, 1.2], [-330, 20, 1], [320, 18, 0.9]] as const) cloud(c, x, y, k);
  c.fillStyle = '#2fa3c4'; c.fillRect(-half, SAND - 11, SCENE_WIDTH, 12);
  c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(-half, SAND - 2, SCENE_WIDTH, 2);
  c.fillStyle = '#f6dca0'; c.fillRect(-half, SAND, SCENE_WIDTH, SCENE_HEIGHT - SAND);
  palm(c, -232, 1, 1.1); palm(c, 240, -1, 1);
}

/** Motion strokes behind a jumping figure. */
function dash(c: Ctx, x: number, y: number, dir: 1 | -1): void {
  c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 3; c.lineCap = 'round';
  c.beginPath(); for (const [dx, dy, l] of [[0, 0, 15], [-5, 9, 19], [1, 18, 13]] as const) { c.moveTo(x + dx * dir, y + dy); c.lineTo(x + (dx - l) * dir, y + dy + 4); } c.stroke();
}

function globe(c: Ctx, y: number, r: number): void {
  c.save(); c.translate(0, y);
  c.fillStyle = '#1f86d6'; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
  c.save(); c.clip(); c.fillStyle = '#57c26b';
  for (const [x, yy, rx, ry, a] of [[-14, -14, 17, 10, -0.5], [-6, 12, 9, 15, 0.3], [20, -5, 11, 16, 0.4], [22, 24, 10, 6, 0]] as const) { c.beginPath(); c.ellipse(x * r / 40, yy * r / 40, rx * r / 40, ry * r / 40, a, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = 'rgba(255,255,255,.28)'; c.beginPath(); c.ellipse(-r * 0.35, -r * 0.45, r * 0.42, r * 0.24, -0.6, 0, Math.PI * 2); c.fill();
  c.restore();
  c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
  c.restore();
}

function trophy(c: Ctx, x: number, foot: number, k: number): void {
  c.save(); c.translate(x, foot); c.scale(k, k);
  c.strokeStyle = INK; c.lineJoin = c.lineCap = 'round';
  for (const [w, col] of [[9, INK], [5, '#ffc928']] as const) { c.lineWidth = w; c.strokeStyle = col; c.beginPath(); c.arc(-15, -44, 9, 0.6, 5.2); c.moveTo(22, -50); c.arc(15, -44, 9, -2.1, 2.5); c.stroke(); }
  c.strokeStyle = INK; c.lineWidth = 2.6; c.fillStyle = '#ffc928';
  c.beginPath(); c.moveTo(-18, -58); c.lineTo(18, -58); c.quadraticCurveTo(18, -28, 4, -24); c.lineTo(4, -13); c.lineTo(-4, -13); c.lineTo(-4, -24); c.quadraticCurveTo(-18, -28, -18, -58); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = '#8a5a2b'; c.beginPath(); c.roundRect(-14, -13, 28, 13, 3); c.fill(); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.ellipse(-9, -46, 3, 8, 0.1, 0, Math.PI * 2); c.fill();
  c.restore();
}

/** A wooden block; the podium and the career steps are made of these. */
function block(c: Ctx, x: number, top: number, w: number, color: string, label = ''): void {
  c.fillStyle = color; c.strokeStyle = INK; c.lineWidth = 2; c.lineJoin = 'round';
  c.beginPath(); c.roundRect(x - w / 2, top, w, SCENE_HEIGHT + 4 - top, 3); c.fill(); c.stroke();
  if (label) { c.fillStyle = INK; c.font = '400 19px "Luckiest Guy","Luckiest Guy Fallback",Impact,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(label, x, 96); }
}

function plus(c: Ctx, x: number, y: number, r: number): void {
  c.fillStyle = '#ffffff'; c.strokeStyle = INK; c.lineWidth = 2.4; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); c.stroke();
  c.strokeStyle = '#1f9d55'; c.lineWidth = 5; c.lineCap = 'round'; const a = r * 0.5;
  c.beginPath(); c.moveTo(x - a, y); c.lineTo(x + a, y); c.moveTo(x, y - a); c.lineTo(x, y + a); c.stroke();
}

function flag(c: Ctx, x: number, foot: number): void {
  c.strokeStyle = INK; c.lineWidth = 3.4; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(x, foot); c.lineTo(x, foot - 44); c.stroke();
  c.fillStyle = '#e63946'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, foot - 44); c.lineTo(x + 25, foot - 35); c.lineTo(x, foot - 26); c.closePath(); c.fill(); c.stroke();
}

const UP_RIGHT = -0.9, UP_LEFT = Math.PI + 0.9;

interface Scene { readonly accent: Accent; readonly skins?: readonly SkinRef[]; paint(c: Ctx, look?: SceneLook): void }

export const MODE_SCENES: Readonly<Record<ModeSceneId, Scene>> = {
  // Two players from anywhere: the globe between them is their net.
  online: { accent: 'online', paint(c) {
    globe(c, 62, 34); footShadow(c, -62, 22); footShadow(c, 62, 22);
    dash(c, -82, 34, 1);
    wobble(c, { x: -56, y: 82, size: 0.66, side: 0, color: 'Orange', face: 'jump', wob: -0.12, sway: 5, gaze: UP_RIGHT });
    wobble(c, { x: 62, size: 0.66, side: 1, color: 'Blau', gaze: UP_LEFT });
    ball(c, -6, 17, 13);
  } },
  // The winner on the top step.
  ranked: { accent: 'online', skins: [CROWNED], paint(c) {
    block(c, -48, 78, 46, '#c9d2dc', '2'); block(c, 48, 82, 46, '#e0a36a', '3'); block(c, 0, 70, 50, '#ffc928', '1');
    wobble(c, { x: -50, y: 78, size: 0.45, side: 0, color: 'Blau', gaze: UP_RIGHT });
    wobble(c, {
      color: 'Grün', x: 50, y: 82, size: 0.45, side: 1, gaze: UP_LEFT,
    });
    wobble(c, { x: 0, y: 70, size: 0.5, side: 0, color: 'Rot', skin: CROWNED, face: 'cheer' });
  } },
  // Two friends close together, and the place for one more.
  friend: { accent: 'online', paint(c) {
    footShadow(c, -34, 26); footShadow(c, 28, 26);
    wobble(c, { x: 28, size: 0.74, side: 1, color: 'Pink', face: 'cheer', sway: -5 });
    wobble(c, { x: -34, size: 0.74, side: 0, color: 'Gelb', face: 'cheer', sway: 5 });
    plus(c, 80, 30, 15);
  } },
  bot: { accent: 'solo', paint(c) {
    footShadow(c, -54, 24); footShadow(c, 54, 24); net(c);
    wobble(c, { x: -54, size: 0.74, side: 0, color: 'Orange', gaze: UP_RIGHT });
    robot(c, { x: 54, size: 0.7, side: 1, lamp: '#5df2ff' });
    ball(c, -8, 20, 13);
  } },
  bots: { accent: 'solo', paint(c) {
    footShadow(c, -54, 24); footShadow(c, 54, 24); net(c);
    robot(c, { x: -54, size: 0.7, side: 0, lamp: '#ffd84a' });
    robot(c, { x: 54, size: 0.7, side: 1, lamp: '#5df2ff' });
    ball(c, 6, 20, 13);
  } },
  // Up the steps to the next opponent.
  career: { accent: 'solo', paint(c, look) {
    block(c, -72, 94, 34, '#f0c57e'); block(c, -40, 90, 34, '#e9b469'); block(c, 14, 86, 78, '#dfa255');
    flag(c, 66, 92);
    ball(c, -62, 79, 14);
    if (look) wobble(c, { x: 12, y: 86, size: 0.62, side: 1, palette: paletteFor(look.fill), skin: skinOf(look) });
  } },
  // One keyboard, two players.
  '2p': { accent: 'local', paint(c) {
    footShadow(c, -56, 24); footShadow(c, 56, 22); net(c);
    wobble(c, { x: -56, size: 0.74, side: 0, color: 'Rot', gaze: UP_RIGHT });
    wobble(c, { x: 54, y: 82, size: 0.74, side: 1, color: 'Blau', face: 'jump', wob: -0.1, gaze: UP_LEFT });
    ball(c, 4, 19, 13);
  } },
  tournament: { accent: 'local', paint(c) {
    for (const x of [-78, -42, 42, 78]) footShadow(c, x, 17);
    wobble(c, { x: -78, size: 0.52, side: 0, color: 'Gelb' });
    wobble(c, { x: 78, size: 0.52, side: 1, color: 'Lila' });
    wobble(c, { x: -42, size: 0.6, side: 0, color: 'Rot', gaze: -0.4 });
    wobble(c, { x: 42, size: 0.6, side: 1, color: 'Blau', gaze: Math.PI + 0.4 });
    trophy(c, 0, FEET + 4, 1.2);
  } },
};

function skinOf(look: SceneLook): SkinRef {
  return normSkinRef(itemById(look.item)?.slot === 'headShape' ? { id: look.item, parts: [] } : { id: 'bumps', parts: [look.item] });
}

/** Paints one tile picture; resolves once drawn. The parts a scene wears load first; paints nothing when `current` is false by then (a newer look was asked for). */
export async function drawModeScene(canvas: HTMLCanvasElement, id: ModeSceneId, look?: SceneLook, current: () => boolean = () => true): Promise<void> {
  const scene = MODE_SCENES[id];
  await loadSkinParts([...scene.skins ?? [], ...look ? [skinOf(look)] : []]);
  if (!current()) return;
  canvas.width = Math.round(SCENE_WIDTH * PIXELS); canvas.height = Math.round(SCENE_HEIGHT * PIXELS);
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(PIXELS, 0, 0, PIXELS, canvas.width / 2, 0);
  beach(c, scene.accent);
  scene.paint(c, look);
}
