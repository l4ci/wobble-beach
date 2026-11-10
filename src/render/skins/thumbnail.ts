import type { Palette } from '../../data/colors';
import { itemById } from '../../data/items';
import { drawPartPass } from './part-pass';
import { buildBodyPath } from './body';
import { drawFace } from './face';
import { anchorFrames, blobGeometry } from './geometry';
import { HEAD_SHAPES } from './head-shapes';
import { eyesForItem, partForItem } from './registry';

const NEUTRAL = blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0);
/** Ausschnitt in Blob-Koordinaten (Welt-px), der in das Kachel-Canvas passt: Kopf, Hals bzw. Körper. */
const WINDOW = 78, HEAD_Y = -72, NECK_Y = -50, BODY_Y = -28;

/**
 * Vorschau eines Items auf einem neutralen Blob: derselbe Zeichencode wie am Spiel-Blob (Körperpfad, Ankerframes,
 * `SkinPart.draw`), nur mit Standard-Geometrie. Kopfform-Items zeigen ihre Kontur, Teile sitzen auf der Standard-Kopfform.
 */
export function drawItemThumb(ctx: CanvasRenderingContext2D, size: number, itemId: string, palette: Palette): void {
  const item = itemById(itemId); if (!item) return;
  const headShape = item.slot === 'headShape' ? HEAD_SHAPES[item.id] ?? HEAD_SHAPES.bumps : HEAD_SHAPES.bumps;
  // Der Körperausschnitt umfasst den ganzen neuen Rahmen bis zu den Füßen.
  const k = size / (item.slot === 'body' ? 100 : WINDOW);
  ctx.save();
  ctx.translate(size / 2, size / 2); ctx.scale(k, k); ctx.translate(0, -(item.slot === 'body' ? BODY_Y : item.slot === 'neck' ? NECK_Y : HEAD_Y));
  const frames = anchorFrames(NEUTRAL, 0, 0, 0, palette, 0);
  const part = partForItem(itemId), body = { g: NEUTRAL, shape: headShape, x: 0, y: 0 };
  if (part) drawPartPass(ctx, part, frames[part.anchor], 'behind', body);
  buildBodyPath(ctx, NEUTRAL, headShape);
  ctx.fillStyle = palette.base; ctx.fill();
  ctx.strokeStyle = palette.line; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
  drawFace(ctx, frames['eye-line'], 'neutral', 0, eyesForItem(itemId), part?.anchor === 'mouth' ? part.id : undefined);
  if (part) drawPartPass(ctx, part, frames[part.anchor], 'front', body);
  ctx.restore();
}
