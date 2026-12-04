import { drawBall } from '../ball';
import { BALL_STYLES } from '../ball-styles';
import { drawSnowTexture } from '../snow';
import { setLoadoutIds } from '../../profile/cosmetic-sets';
import { PALETTES, type Palette } from '../../data/colors';
import { itemById } from '../../data/items';
import { drawPartPass, PART_ORDER } from './part-pass';
import { buildBodyPath } from './body';
import { drawFace, frontEyeCenter } from './face';
import { anchorFrames, blobGeometry } from './geometry';
import { HEAD_SHAPES } from './head-shapes';
import { eyesForItem, partForItem, resolveSkin } from './registry';
import { fitFrameFor, SLOT_FRAMES } from './fit';

const NEUTRAL = blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0);
/** Ausschnitt in Blob-Koordinaten (Welt-px), der in das Kachel-Canvas passt: Kopf, Hals bzw. Körper. */
const WINDOW = 78, HEAD_Y = -72, NECK_Y = -50, BODY_Y = -28;

/**
 * Vorschau eines Items auf einem neutralen Blob: derselbe Zeichencode wie am Spiel-Blob (Körperpfad, Ankerframes,
 * `SkinPart.draw`), nur mit Standard-Geometrie. Kopfform-Items zeigen ihre Kontur; Teile sitzen auf dem Standardkopf oder ihrer Render-Unterlage.
 */
export function drawItemThumb(ctx: CanvasRenderingContext2D, size: number, itemId: string, palette: Palette): void {
  const item = itemById(itemId); if (!item) return;
  const part = partForItem(itemId);
  const headShape = part?.headShape ?? (item.slot === 'headShape' ? HEAD_SHAPES[item.id] ?? HEAD_SHAPES.bumps : HEAD_SHAPES.bumps);
  const frames = anchorFrames(NEUTRAL, 0, 0, 0, palette, 0);
  // Default crops stay pixel-identical; explicitly larger parts include their full
  // neutral fit envelope with padding (the Santa beard hangs below the head crop).
  let windowSize = item.slot === 'body' ? 100 : WINDOW, cx = 0;
  let cy = item.slot === 'body' ? BODY_Y : item.slot === 'neck' ? NECK_Y : HEAD_Y;
  if (part) {
    const envelope = fitFrameFor(part.id, part.anchor);
    // Cheek ink is wholly inside the head. Its facing-union fit envelope must
    // not enlarge the approved head crop merely because the eye anchor moves.
    const clippedCheeks = part.clipToBody && part.anchor === 'eye-line';
    if (envelope !== SLOT_FRAMES[part.anchor] && !clippedCheeks) {
      const f = frames[part.anchor], pad = 4;
      const x0 = Math.min(-windowSize / 2, f.x + envelope.x0 - pad), x1 = Math.max(windowSize / 2, f.x + envelope.x1 + pad);
      const y0 = Math.min(cy - windowSize / 2, f.y + envelope.y0 - pad), y1 = Math.max(cy + windowSize / 2, f.y + envelope.y1 + pad);
      windowSize = Math.max(x1 - x0, y1 - y0); cx = (x0 + x1) / 2; cy = (y0 + y1) / 2;
    }
  }
  const k = size / windowSize;
  ctx.save();
  ctx.translate(size / 2, size / 2); ctx.scale(k, k); ctx.translate(-cx, -cy);
  const body = { g: NEUTRAL, shape: headShape, x: 0, y: 0 };
  if (part) drawPartPass(ctx, part, frames[part.anchor], 'behind', body);
  buildBodyPath(ctx, NEUTRAL, headShape);
  ctx.fillStyle = palette.base; ctx.fill();
  ctx.strokeStyle = palette.line; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
  drawFace(ctx, frames['eye-line'], 'neutral', 0, eyesForItem(itemId), part?.anchor === 'mouth' ? part.id : undefined);
  if (part) drawPartPass(ctx, part, frames[part.anchor], 'front', body);
  ctx.restore();
}

/** A whole neutral wobble wearing every set member, using the game's rear/body/face/front paint order. */
export function drawSetThumb(ctx: CanvasRenderingContext2D, size: number, itemIds: readonly string[], palette: Palette): void {
  const loadout = setLoadoutIds({ items: itemIds });
  if (loadout.color) palette = PALETTES[loadout.color];
  const skin = resolveSkin({ id: 'bumps', parts: loadout.parts });
  const frames = anchorFrames(NEUTRAL, 0, 0, 0, palette, 0);
  frames['eye-line'].frontEye = frontEyeCenter(skin.eyes);
  // Include the complete body and each part's approved envelope, with four world-pixels of breathing room.
  let x0 = -44, x1 = 44, y0 = -108, y1 = 4;
  for (const part of skin.parts) {
    const box = fitFrameFor(part.id, part.anchor), f = frames[part.anchor];
    x0 = Math.min(x0, f.x + box.x0 - 4); x1 = Math.max(x1, f.x + box.x1 + 4);
    y0 = Math.min(y0, f.y + box.y0 - 4); y1 = Math.max(y1, f.y + box.y1 + 4);
  }
  // Leave the lower-right corner clear for the set ball, without changing wearable-only crops.
  if (loadout.ball) x1 += 32;
  const k = size / Math.max(x1 - x0, y1 - y0), body = { g: NEUTRAL, shape: skin.headShape, x: 0, y: 0 };
  ctx.save();
  ctx.translate(size / 2, size / 2); ctx.scale(k, k); ctx.translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
  for (const part of skin.parts) drawPartPass(ctx, part, frames[part.anchor], 'behind', body);
  buildBodyPath(ctx, NEUTRAL, skin.headShape);
  ctx.fillStyle = palette.base; ctx.fill();
  if (loadout.color && palette.material === 'snow') { ctx.save(); ctx.clip(); drawSnowTexture(ctx); ctx.restore(); }
  ctx.strokeStyle = palette.line; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
  drawFace(ctx, frames['eye-line'], 'neutral', 0, skin.eyes, skin.parts.find(p => p.anchor === 'mouth')?.id);
  for (const anchor of PART_ORDER) for (const part of skin.parts) if (part.anchor === anchor) drawPartPass(ctx, part, frames[anchor], 'front', body);
  ctx.restore();
  if (loadout.ball) {
    drawBall(ctx, { x: size * 54 / 64, y: size * 54 / 64, ang: 0.4, vx: 0, vy: 0, lastHitBy: -1, grounded: false }, size / 8, null, BALL_STYLES[loadout.ball]);
  }
}
