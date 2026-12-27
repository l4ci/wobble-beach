import { BLOB_UP_Y, INK, LABEL_FONT } from '../config/constants';
import type { ReactionId } from '../config/reactions';
import { EMOJI_FONT, reactionGlyph } from './reaction-glyph';
import { uiK, type View } from './view';

/** What the canvas needs of a reaction bubble; `game/reactions` produces it. */
export interface BubbleView { id: ReactionId; /** Opacity 0..1. */ alpha: number }

/** Bubble box and the glyph in it; `PAD` stays free on each side whatever the device's emoji font measures, `EDGE` to the edge of the screen. */
const W = 46, H = 38, TAIL = 9, GAP = 30, RADIUS = 12, EDGE = 3, PAD = 3, EMOJI = 28, SIGN = 22;

/** Speech bubble above a blob (world coordinates), following the blob each frame. With a view it grows on small screens and its box stays on the screen; the tail stays at the blob. */
export function drawReactionBubble(ctx: CanvasRenderingContext2D, blob: { x: number; y: number }, bubble: BubbleView, size = 1, view?: Pick<View, 's' | 'x0' | 'x1'>, glyph = reactionGlyph(bubble.id)): void {
  const zoom = view ? uiK(view) : 1, room = W / 2 + EDGE;
  // Centre of the box from the tail, in bubble units.
  const mid = view ? Math.max((view.x0 - blob.x) / zoom + room, Math.min((view.x1 - blob.x) / zoom - room, 0)) : 0;
  const reach = W / 2 - RADIUS - 7, foot = Math.max(mid - reach, Math.min(mid + reach, 0));   // the tail grows out of the straight part of the box
  ctx.save();
  ctx.translate(blob.x, blob.y - BLOB_UP_Y * size - GAP);   // the tip of the tail
  ctx.scale(zoom, zoom);
  ctx.globalAlpha = bubble.alpha;
  ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(mid - W / 2, -TAIL - H, W, H, RADIUS);
  ctx.moveTo(foot - 7, -TAIL); ctx.lineTo(0, 0); ctx.lineTo(foot + 7, -TAIL);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.fillRect(foot - 6, -TAIL - 2, 12, 4);   // joins the tail to the box
  // Emoji fonts differ in width and baseline: centre the measured ink and shrink it where it would leave the box.
  ctx.font = glyph.emoji ? EMOJI_FONT(EMOJI) : LABEL_FONT(SIGN);
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = INK;
  const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right, actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = ctx.measureText(glyph.text);
  const fit = Math.min(1, (W - 2 * PAD) / (left + right), (H - 2 * PAD) / (up + down));
  ctx.translate(mid, -TAIL - H / 2);
  ctx.scale(fit, fit);
  ctx.fillText(glyph.text, (left - right) / 2, (up - down) / 2);
  ctx.restore();
}
