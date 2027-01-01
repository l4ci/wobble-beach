import { COLOR_NAMES, DEFAULT_COLOR, PALETTES, paletteFor, type ColorName } from '../../data/colors';
import type { FaceKind } from '../../config/face-kind';
import type { SkinRef } from '../../config/types';
import { colorOfItem, itemById, normSkinRef } from '../../data/items';
import { ballById } from '../../data/balls';
import { DEFAULT_BALL } from '../../config/balls';
import { drawBall } from '../ball';
import { BALL_STYLES } from '../ball-styles';
import { mkBlob } from '../../sim/blob';
import { drawBlob } from '../blob';
import { DEFAULT_SKIN_REF, loadSkinParts, resolveSkin, skinPartsLoaded } from './registry';

/** Fixed full-figure window: current hats reach about y=-135, feet y=2. */
export const ITEM_IMAGE_SIZE = 160;

/** One catalog item or ball, with the same renderer as the game. */
export function renderItemImage(id: string, doc: Document = document): HTMLCanvasElement {
  const item = itemById(id), ball = ballById(id);
  const color = colorOfItem(id);
  if (!item && !ball && !color) throw new Error(`Unknown item: ${id}`);
  const canvas = doc.createElement('canvas');
  canvas.width = canvas.height = ITEM_IMAGE_SIZE;
  const ctx = canvas.getContext('2d')!;
  if (ball) {
    const style = BALL_STYLES[ball.id];
    drawBall(ctx, { x: 80, y: 80, ang: 0.4, vx: 0, vy: 0, lastHitBy: -1, grounded: false }, 72, null, style);
  } else {
    const palette = PALETTES[color ?? 'Orange'];
    const blob = mkBlob(80, palette.base, palette.shade, '');
    blob.y = 144;
    drawBlob(ctx, blob, 0, {
      shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette,
      look: { x: blob.x + 100, y: blob.y - 70 },
      ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
      skin: resolveSkin(!item ? { id: 'bumps', parts: [] } : item.slot === 'headShape' ? { id, parts: [] } : { id: 'bumps', parts: [id] }),
    });
  }

  // Check the alpha mask before saving; a future oversized item must not silently crop.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let n = 0; n < ITEM_IMAGE_SIZE; n++) {
    for (const [x, y] of [[n, 0], [n, ITEM_IMAGE_SIZE - 1], [0, n], [ITEM_IMAGE_SIZE - 1, n]]) {
      if (pixels[(y * ITEM_IMAGE_SIZE + x) * 4 + 3]) throw new Error(`Item ${id} touches the image edge`);
    }
  }
  return canvas;
}

/** What a player wears, as the public profile carries it (#2325): head shape and part item ids, colour name and ball id. */
export interface WornLook { skin: string; parts: readonly string[]; color: string; /** Without one the wobble stands alone, in the middle (a leaderboard row, #3258). */ ball?: string }

/** Side of the square profile wobble canvas (CSS scales it into the card's slot). */
export const PROFILE_WOBBLE_SIZE = 160;

/**
 * The player's wobble in a row of the friends list (#2325): the figure in its skin and colour, the ball at its feet, with the
 * game's renderer. Ids this client does not know (a newer client published them) fall back as the save codecs do: unknown
 * parts are dropped (`normSkinRef`), an unknown colour is the default colour, an unknown ball the default ball. Loads the
 * parts first; resolves once drawn.
 */
export async function drawProfileWobble(canvas: HTMLCanvasElement, look: WornLook): Promise<void> {
  await loadProfileParts(look);
  paintProfileWobble(canvas, look);
}

const profileRef = (look: WornLook): SkinRef => normSkinRef({ id: look.skin, parts: [...look.parts] });

/** Loads the part files `look` draws. */
export const loadProfileParts = (look: WornLook): Promise<void> => loadSkinParts([profileRef(look)]);

/**
 * `drawProfileWobble` at once: the whole look when its parts are there (true), else the default figure in its colour until they are
 * (false). `colorEffects` false in Purist mode: plain colour paint.
 */
export function paintProfileWobble(canvas: HTMLCanvasElement, look: WornLook, colorEffects = true): boolean {
  const own = profileRef(look), whole = skinPartsLoaded([own]), ref = whole ? own : DEFAULT_SKIN_REF;
  canvas.width = canvas.height = PROFILE_WOBBLE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return whole;
  ctx.clearRect(0, 0, PROFILE_WOBBLE_SIZE, PROFILE_WOBBLE_SIZE);
  const color: ColorName = (COLOR_NAMES as readonly string[]).includes(look.color) ? look.color as ColorName : DEFAULT_COLOR;
  const palette = PALETTES[color];
  ctx.save();
  // The full figure (hats reach about 135 above the feet) at 0.85, a little left of centre so the ball fits beside it.
  // Without a ball it fills the slot: larger, and in the middle.
  const alone = look.ball === undefined, k = alone ? 1.05 : 0.85;
  ctx.translate(alone ? 80 - 80 * k : 2, alone ? 0 : 16);
  ctx.scale(k, k);
  const blob = mkBlob(80, palette.base, palette.shade, '');
  blob.y = 144;
  drawBlob(ctx, blob, 0, {
    shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette, colorEffects,
    look: { x: blob.x + 100, y: blob.y - 70 },
    ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
    skin: resolveSkin(ref),
  });
  ctx.restore();
  if (look.ball === undefined) return whole;
  const ball = ballById(look.ball) ?? ballById(DEFAULT_BALL)!;
  // Inside the round slot the card clips the canvas to: centre 60 px from the middle, 16 px radius.
  drawBall(ctx, { x: 122, y: 120, ang: 0.4, vx: 0, vy: 0, lastHitBy: -1, grounded: false }, 16, null, BALL_STYLES[ball.id]);
  return whole;
}

/** Drawing window of a result figure in wobble units: hats reach about 135 above the feet, head items 57 to each side. */
export const RESULT_FIGURE = { width: 128, height: 140, feet: 138 } as const;

/** One player of a finished match: what the side wore, its face and the side it faces from (0 looks right, 1 looks left). */
export interface ResultFigure { skin: SkinRef; fill: string; face: FaceKind; side: 0 | 1; /** False in Purist mode: plain colour paint. */ colorEffects: boolean }

/** A player's wobble on the result board (#2809), feet on the canvas's bottom edge, `height` canvas pixels tall. A skin whose parts are not loaded draws as the default look, as on the court. */
export function drawResultWobble(canvas: HTMLCanvasElement, figure: ResultFigure, height: number): void {
  const ref = skinPartsLoaded([figure.skin]) ? normSkinRef({ id: figure.skin.id, parts: [...figure.skin.parts] }) : DEFAULT_SKIN_REF;
  const k = height / RESULT_FIGURE.height;
  canvas.width = Math.round(RESULT_FIGURE.width * k); canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(k, k);
  const palette = paletteFor(figure.fill);
  const blob = mkBlob(RESULT_FIGURE.width / 2, palette.base, palette.shade, '');
  blob.y = RESULT_FIGURE.feet;
  drawBlob(ctx, blob, figure.side, {
    shadow: null, frame: 0, phase: 'menu', face: figure.face, palette, colorEffects: figure.colorEffects,
    look: { x: blob.x + (figure.side === 0 ? 100 : -100), y: blob.y - 70 },
    ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
    skin: resolveSkin(ref),
  });
}
