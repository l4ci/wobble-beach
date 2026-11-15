import { PALETTES } from '../../data/colors';
import { colorOfItem, itemById } from '../../data/items';
import { ballById } from '../../data/balls';
import { drawBall } from '../ball';
import { BALL_STYLES } from '../ball-styles';
import { mkBlob } from '../../sim/blob';
import { drawBlob } from '../blob';
import { resolveSkin } from './registry';

/** Fixed full-figure window: current hats reach about y=-135, feet y=2. */
export const ITEM_IMAGE_SIZE = 160;

/** One catalog item or ball, with the same renderer as the game. */
export function renderItemImage(id: string, doc: Document = document): HTMLCanvasElement {
  const item = itemById(id), ball = ballById(id);
  const color = colorOfItem(id);
  if (!item && !ball && !color) throw new Error(`Unbekanntes Item: ${id}`);
  const canvas = doc.createElement('canvas');
  canvas.width = canvas.height = ITEM_IMAGE_SIZE;
  const ctx = canvas.getContext('2d')!;
  if (ball) {
    const style = BALL_STYLES[ball.style];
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
      if (pixels[(y * ITEM_IMAGE_SIZE + x) * 4 + 3]) throw new Error(`Item ${id} berührt den Bildrand`);
    }
  }
  return canvas;
}
