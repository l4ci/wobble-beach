import { COLOR_NAMES, DEFAULT_COLOR, PALETTES, paletteFor, type ColorName } from '../../data/colors';
import type { SkinRef } from '../../config/types';
import { colorOfItem, itemById, normSkinRef } from '../../data/items';
import { ballById } from '../../data/balls';
import { DEFAULT_BALL } from '../../config/balls';
import { drawBall } from '../ball';
import { BALL_STYLES } from '../ball-styles';
import { mkBlob } from '../../sim/blob';
import { drawBlob } from '../blob';
import { loadSkinParts, resolveSkin } from './registry';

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
export interface WornLook { skin: string; parts: readonly string[]; color: string; ball: string }

/** Side of the square profile wobble canvas (CSS scales it into the card's slot). */
export const PROFILE_WOBBLE_SIZE = 160;

/**
 * The player's wobble for the public profile card (#2325): the figure in its skin and colour, the ball at its feet, with the
 * game's renderer. Ids this client does not know (a newer client published them) fall back as the save codecs do: unknown
 * parts are dropped (`normSkinRef`), an unknown colour is the default colour, an unknown ball the default ball. Loads the
 * parts first; resolves once drawn.
 */
export async function drawProfileWobble(canvas: HTMLCanvasElement, look: WornLook): Promise<void> {
  const ref = normSkinRef({ id: look.skin, parts: [...look.parts] });
  await loadSkinParts([ref]);
  canvas.width = canvas.height = PROFILE_WOBBLE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, PROFILE_WOBBLE_SIZE, PROFILE_WOBBLE_SIZE);
  const color: ColorName = (COLOR_NAMES as readonly string[]).includes(look.color) ? look.color as ColorName : DEFAULT_COLOR;
  const palette = PALETTES[color];
  ctx.save();
  // The full figure (hats reach about 135 above the feet) at 0.85, a little left of centre so the ball fits beside it.
  ctx.translate(2, 16);
  ctx.scale(0.85, 0.85);
  const blob = mkBlob(80, palette.base, palette.shade, '');
  blob.y = 144;
  drawBlob(ctx, blob, 0, {
    shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette,
    look: { x: blob.x + 100, y: blob.y - 70 },
    ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
    skin: resolveSkin(ref),
  });
  ctx.restore();
  const ball = ballById(look.ball) ?? ballById(DEFAULT_BALL)!;
  // Inside the round slot the card clips the canvas to: centre 60 px from the middle, 16 px radius.
  drawBall(ctx, { x: 122, y: 120, ang: 0.4, vx: 0, vy: 0, lastHitBy: -1, grounded: false }, 16, null, BALL_STYLES[ball.id]);
}

/**
 * One side of a stored replay, as it was worn (#2612): the skin and the fill colour the match recorded, without the ball. Unknown
 * parts drop out as in `drawProfileWobble`; a fill that is no palette colour draws in the default colour. Resolves once drawn.
 * `size` is the side of the square canvas, for places that show the figure larger than a list row (#2811).
 */
export async function drawReplayWobble(canvas: HTMLCanvasElement, skin: SkinRef, fill: string, size = PROFILE_WOBBLE_SIZE): Promise<void> {
  const ref = normSkinRef({ id: skin.id, parts: [...skin.parts] });
  await loadSkinParts([ref]);
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, size, size);
  ctx.scale(size / PROFILE_WOBBLE_SIZE, size / PROFILE_WOBBLE_SIZE);
  const palette = paletteFor(fill);
  // The full figure (hats reach about 135 above the feet), centred.
  ctx.translate(12, 16);
  ctx.scale(0.85, 0.85);
  const blob = mkBlob(80, palette.base, palette.shade, '');
  blob.y = 144;
  drawBlob(ctx, blob, 0, {
    shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette,
    look: { x: blob.x + 100, y: blob.y - 70 },
    ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
    skin: resolveSkin(ref),
  });
}
