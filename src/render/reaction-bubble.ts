import { BLOB_UP_Y } from '../config/constants';

/** What the canvas needs of a reaction bubble; `game/reactions` produces it. */
export interface BubbleView { emoji: string; /** Opacity 0..1. */ alpha: number }

const W = 46, H = 38, TAIL = 9, GAP = 30;

/** Speech bubble above a blob (world coordinates), following the blob each frame. */
export function drawReactionBubble(ctx: CanvasRenderingContext2D, blob: { x: number; y: number }, bubble: BubbleView): void {
  const top = blob.y - BLOB_UP_Y - GAP - H - TAIL, left = blob.x - W / 2;
  ctx.save();
  ctx.globalAlpha = bubble.alpha;
  ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(left, top, W, H, 12);
  ctx.moveTo(blob.x - 7, top + H); ctx.lineTo(blob.x, top + H + TAIL); ctx.lineTo(blob.x + 7, top + H);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.fillRect(blob.x - 6, top + H - 2, 12, 4);   // joins the tail to the box
  ctx.font = '24px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(bubble.emoji, blob.x, top + H / 2 + 1);
  ctx.restore();
}
