import { BLOB_UP_Y, INK, LABEL_FONT } from '../config/constants';
import type { ReactionId } from '../config/reactions';
import { EMOJI_FONT, reactionGlyph } from './reaction-glyph';

/** What the canvas needs of a reaction bubble; `game/reactions` produces it. */
export interface BubbleView { id: ReactionId; /** Opacity 0..1. */ alpha: number }

/** Bubble box and the glyph in it; `PAD` stays free on each side whatever the device's emoji font measures. */
const W = 46, H = 38, TAIL = 9, GAP = 30, PAD = 3, EMOJI = 28, SIGN = 22;

/** Speech bubble above a blob (world coordinates), following the blob each frame. `zoom` enlarges it on small screens (`uiK`). */
export function drawReactionBubble(ctx: CanvasRenderingContext2D, blob: { x: number; y: number }, bubble: BubbleView, size = 1, zoom = 1, glyph = reactionGlyph(bubble.id)): void {
  ctx.save();
  ctx.translate(blob.x, blob.y - BLOB_UP_Y * size - GAP);   // the tip of the tail
  ctx.scale(zoom, zoom);
  ctx.globalAlpha = bubble.alpha;
  ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-W / 2, -TAIL - H, W, H, 12);
  ctx.moveTo(-7, -TAIL); ctx.lineTo(0, 0); ctx.lineTo(7, -TAIL);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.fillRect(-6, -TAIL - 2, 12, 4);   // joins the tail to the box
  // Emoji fonts differ in width and baseline: centre the measured ink and shrink it where it would leave the box.
  ctx.font = glyph.emoji ? EMOJI_FONT(EMOJI) : LABEL_FONT(SIGN);
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = INK;
  const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right, actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = ctx.measureText(glyph.text);
  const fit = Math.min(1, (W - 2 * PAD) / (left + right), (H - 2 * PAD) / (up + down));
  ctx.translate(0, -TAIL - H / 2);
  ctx.scale(fit, fit);
  ctx.fillText(glyph.text, (left - right) / 2, (up - down) / 2);
  ctx.restore();
}
