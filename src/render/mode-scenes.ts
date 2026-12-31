import { PALETTES, paletteFor, type ColorName, type Palette } from '../data/colors';
import { itemById, normSkinRef } from '../data/items';
import { DEFAULT_BALL } from '../config/balls';
import type { FaceKind } from '../config/face-kind';
import type { SkinRef } from '../config/types';
import { drawBall } from './ball';
import { BALL_STYLES } from './ball-styles';
import { drawBeach, globe, INK, robot, trophy, type BeachLayout, type BeachSky, type Ctx } from './beach';
import { roundPostGradient } from './net';
import { frontEyeCenter } from './skins/face';
import { drawFigure } from './skins/figure';
import { CROUCH_FLAT, MOVES_STANDARD } from '../config/moves';
import { anchorFrames, blobGeometry } from './skins/geometry';
import { loadSkinParts, resolveSkin } from './skins/registry';

/**
 * The small pictures of the play tiles (#2812): one beach scene per mode, painted once with the game's own wobble and ball
 * renderer. The module loads when the Play screen opens, never with the first screen.
 *
 * A scene is `SCENE_WIDTH` x 100 units around x = 0 and the tile crops it with `object-fit: cover`: everything that tells the
 * mode apart stays within 100 units of the middle, the rest is beach that only a wide tile shows.
 */
export type ModeSceneId = 'online' | 'ranked' | 'turbo' | 'friend' | 'cup' | 'bot' | 'bots' | 'run' | 'career' | '2p' | '2v2' | '2v2-room' | '2v2-solo' | 'tournament' | 'crouch' | 'spike' | 'dive';

/** What the career scene shows: the item that marks the next opponent, on a body of this fill. */
export interface SceneLook { readonly item: string; readonly fill: string }

export const SCENE_WIDTH = 850, SCENE_HEIGHT = 100;
/** Canvas pixels per unit: about three per CSS pixel at the tile's size. */
const PIXELS = 1.44;
/** Foot line of the figures and the top of the sand. */
const FEET = 90, SAND = 76;
/** The beach behind every scene. */
const BEACH: BeachLayout = {
  width: SCENE_WIDTH, height: SCENE_HEIGHT, sand: SAND,
  clouds: [[-150, 26, 1.1], [-84, 15, 0.7], [90, 18, 0.8], [172, 30, 1.2], [-330, 20, 1], [320, 18, 0.9]],
  palms: [[-232, SAND + 6, 1, 1.1], [240, SAND + 6, -1, 1]],
};

interface Pose { x: number; y?: number; size: number; side: 0 | 1; color?: ColorName; palette?: Palette; skin?: SkinRef; face?: FaceKind; wob?: number; sway?: number; gaze?: number; low?: number; long?: number }

const PLAIN: SkinRef = { id: 'bumps', parts: [] };
const CROWNED: SkinRef = { id: 'bumps', parts: ['crown'] };

function footShadow(c: Ctx, x: number, rx: number): void {
  c.fillStyle = 'rgba(90,60,20,.22)';
  c.beginPath(); c.ellipse(x, FEET + 1, rx, 3.4, 0, 0, Math.PI * 2); c.fill();
}

/** A full crouch as a new match draws it. */
const CROUCH = MOVES_STANDARD.crouchHeight / CROUCH_FLAT;
const geometry = (p: Pose) => blobGeometry({ wob: p.wob ?? 0, wobT: 0, sway: p.sway ?? 0, shrinkT: 0, low: p.low, long: p.long }, 0, 0);

function wobble(c: Ctx, p: Pose): void {
  const g = geometry(p), palette = p.palette ?? PALETTES[p.color ?? 'Orange'], skin = resolveSkin(p.skin ?? PLAIN), face = p.face ?? 'neutral';
  const frames = anchorFrames(g, 0, 0, p.side, palette, p.gaze ?? (p.side === 0 ? 0 : Math.PI), face);
  frames['eye-line'].frontEye = frontEyeCenter(skin.eyes);
  c.save(); c.translate(p.x, p.y ?? FEET); c.scale(p.size, p.size);
  drawFigure(c, { g, x: 0, y: 0, palette, frames, skin, face, bodyStyle: { kind: 'shaded' } });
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

/** Motion strokes behind a jumping figure. */
function dash(c: Ctx, x: number, y: number, dir: 1 | -1): void {
  c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 3; c.lineCap = 'round';
  c.beginPath(); for (const [dx, dy, l] of [[0, 0, 15], [-5, 9, 19], [1, 18, 13]] as const) { c.moveTo(x + dx * dir, y + dy); c.lineTo(x + (dx - l) * dir, y + dy + 4); } c.stroke();
}

/** The way the ball takes, with a head at its end. */
function path(c: Ctx, [[x1, y1], [x2, y2]]: readonly [readonly [number, number], readonly [number, number]], head: boolean): void {
  const a = Math.atan2(y2 - y1, x2 - x1);
  c.strokeStyle = '#ffffff'; c.lineWidth = 3.6; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2);
  if (head) { c.moveTo(x2 - 9 * Math.cos(a - 0.6), y2 - 9 * Math.sin(a - 0.6)); c.lineTo(x2, y2); c.lineTo(x2 - 9 * Math.cos(a + 0.6), y2 - 9 * Math.sin(a + 0.6)); }
  c.stroke();
}

/** A wooden block; the podium and the career steps are made of these. */
function block(c: Ctx, x: number, top: number, w: number, color: string, label = ''): void {
  c.fillStyle = color; c.strokeStyle = INK; c.lineWidth = 2; c.lineJoin = 'round';
  c.beginPath(); c.roundRect(x - w / 2, top, w, SCENE_HEIGHT + 4 - top, 3); c.fill(); c.stroke();
  if (label) { c.fillStyle = INK; c.font = '400 19px "Luckiest Guy","Luckiest Guy Fallback",Impact,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(label, x, 96); }
}

/** A bonus card with a star in its group's colour. */
function card(c: Ctx, x: number, y: number, turn: number, fill: string, star: string): void {
  c.save(); c.translate(x, y); c.rotate(turn);
  c.fillStyle = fill; c.strokeStyle = INK; c.lineWidth = 2.4;
  c.beginPath(); c.roundRect(-14, -21, 28, 42, 5); c.fill(); c.stroke();
  c.fillStyle = star; c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 4 : 9; c.lineTo(r * Math.cos(a), r * Math.sin(a)); }
  c.closePath(); c.fill(); c.restore();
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

interface Scene { readonly accent: BeachSky; readonly skins?: readonly SkinRef[]; paint(c: Ctx, look?: SceneLook): void }

/** The cup between its players: the tournament of one device and the one between devices tell the same story in their group's colour. */
function paintTournament(c: Ctx): void {
  for (const x of [-78, -42, 42, 78]) footShadow(c, x, 17);
  wobble(c, { x: -78, size: 0.52, side: 0, color: 'Gelb' });
  wobble(c, { x: 78, size: 0.52, side: 1, color: 'Lila' });
  wobble(c, { x: -42, size: 0.6, side: 0, color: 'Rot', gaze: -0.4 });
  wobble(c, { x: 42, size: 0.6, side: 1, color: 'Blau', gaze: Math.PI + 0.4 });
  trophy(c, 0, FEET + 4, 1.2);
}

/** Two against two (#3000): a player on the head of a teammate, against two bots. */
function paintTeams(c: Ctx): void {
  for (const x of [-46, 29, 60]) footShadow(c, x, 16);
  net(c, 44);
  wobble(c, { x: -46, size: 0.52, side: 0, color: 'Blau', gaze: UP_RIGHT });
  wobble(c, { x: -44, y: 54, size: 0.52, side: 0, color: 'Orange', face: 'cheer', gaze: UP_RIGHT });
  robot(c, { x: 60, foot: FEET, size: 0.46, side: 1, lamp: '#ffd84a' });
  robot(c, { x: 29, foot: FEET, size: 0.46, side: 1, lamp: '#5df2ff' });
  ball(c, 6, 20, 11);
}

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
  // Ranked Turbo (#2926): the leader sprints after the ball and leaves the rival behind.
  turbo: { accent: 'online', skins: [CROWNED], paint(c) {
    footShadow(c, -58, 18); footShadow(c, 14, 20);
    dash(c, -12, 40, 1); dash(c, -18, 60, 1);
    wobble(c, { x: -62, size: 0.5, side: 0, color: 'Blau', wob: -0.05, sway: 6, gaze: 0 });
    wobble(c, { x: 18, y: 86, size: 0.58, side: 0, color: 'Rot', skin: CROWNED, face: 'jump', wob: -0.12, sway: 12, gaze: UP_RIGHT });
    ball(c, 62, 28, 12);
  } },
  // Two friends close together, and the place for one more.
  friend: { accent: 'online', paint(c) {
    footShadow(c, -34, 26); footShadow(c, 28, 26);
    wobble(c, { x: 28, size: 0.74, side: 1, color: 'Pink', face: 'cheer', sway: -5 });
    wobble(c, { x: -34, size: 0.74, side: 0, color: 'Gelb', face: 'cheer', sway: 5 });
    plus(c, 80, 30, 15);
  } },
  cup: { accent: 'online', paint: paintTournament },
  bot: { accent: 'solo', paint(c) {
    footShadow(c, -54, 24); footShadow(c, 54, 24); net(c);
    wobble(c, { x: -54, size: 0.74, side: 0, color: 'Orange', gaze: UP_RIGHT });
    robot(c, { x: 54, foot: FEET, size: 0.7, side: 1, lamp: '#5df2ff' });
    ball(c, -8, 20, 13);
  } },
  bots: { accent: 'solo', paint(c) {
    footShadow(c, -54, 24); footShadow(c, 54, 24); net(c);
    robot(c, { x: -54, foot: FEET, size: 0.7, side: 0, lamp: '#ffd84a' });
    robot(c, { x: 54, foot: FEET, size: 0.7, side: 1, lamp: '#5df2ff' });
    ball(c, 6, 20, 13);
  } },
  // The three bonuses to choose from after a win (#2976).
  run: { accent: 'solo', paint(c) {
    footShadow(c, -58, 22);
    wobble(c, { x: -58, size: 0.7, side: 0, color: 'Blau', face: 'cheer', gaze: UP_RIGHT });
    card(c, -8, 54, -0.1, '#cfe4ff', '#2f7de0'); card(c, 62, 54, 0.1, '#cdeedb', '#1f9d63'); card(c, 27, 48, 0, '#ffd9cf', '#e0563b');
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
  '2v2': { accent: 'local', paint: paintTeams },
  '2v2-solo': { accent: 'solo', paint: paintTeams },
  '2v2-room': { accent: 'online', paint: paintTeams },
  tournament: { accent: 'local', paint: paintTournament },
  // The three playtest moves (#2982), in the poses the match draws.
  crouch: { accent: 'solo', paint(c) {
    footShadow(c, 0, 34);
    wobble(c, { x: 0, size: 0.8, side: 0, color: 'Orange', low: CROUCH, gaze: -Math.PI / 2 });
    ball(c, 4, 36, 12); path(c, [[-24, 14], [-10, 30]], false); path(c, [[16, 28], [30, 18]], true);
  } },
  spike: { accent: 'solo', paint(c) {
    footShadow(c, -14, 18);
    wobble(c, { x: -14, y: 82, size: 0.68, side: 0, color: 'Orange', face: 'smash', wob: -0.12, sway: 8, gaze: UP_RIGHT });
    ball(c, 14, 28, 12); path(c, [[29, 35], [62, 52]], true);
  } },
  dive: { accent: 'solo', paint(c) {
    footShadow(c, -4, 36);
    dash(c, -48, 64, 1);
    wobble(c, { x: -6, size: 0.8, side: 0, color: 'Orange', face: 'smash', low: CROUCH, long: 1, gaze: 0 });
    ball(c, 44, 66, 12); path(c, [[48, 50], [54, 26]], true);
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
  drawBeach(c, scene.accent, BEACH);
  scene.paint(c, look);
}
