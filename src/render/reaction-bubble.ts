import { BLOB_UP_Y } from '../config/constants';
import type { ReactionId } from '../config/reactions';
import { drawCanvasIcon, onDemandDrawings, prepareCanvasIcon } from './icons/canvas';
import { glyphs, registry } from './icons/reaction-registry';

/** What the canvas needs of a reaction bubble; `game/reactions` produces it. */
export interface BubbleView { id: ReactionId; /** Opacity 0..1. */ alpha: number }

const W = 46, H = 38, TAIL = 9, GAP = 30, ICON = 26;

/** Longest a decode holds its bubble back; a drawing that is not ready by then shows once it is. */
export const BUBBLES_TIMEOUT_MS = 1500;

/** Canvas images of the reaction drawings: only reactions that are shown or picked are decoded (#1460, see `onDemandDrawings`). */
const drawings = onDemandDrawings<ReactionId>(id => prepareCanvasIcon(glyphs.find(g => g.id === id)!.iconId, registry), BUBBLES_TIMEOUT_MS);

/** Starts decoding the given drawings: the frame calls it for the bubbles it is about to draw, the open reaction wheel for all six. */
export function requestReactionBubbles(ids: Iterable<ReactionId>): void { drawings.request(ids); }

/** Decodes the given drawings; settles when each is ready, failed or timed out, never rejects. */
export function prepareReactionBubbles(ids: Iterable<ReactionId>): Promise<void> { return drawings.prepare(ids); }

/** Speech bubble above a blob (world coordinates), following the blob each frame. */
export function drawReactionBubble(ctx: CanvasRenderingContext2D, blob: { x: number; y: number }, bubble: BubbleView, size = 1): void {
  if (drawings.held(bubble.id)) return;   // no frame shows an empty bubble while its drawing decodes
  const top = blob.y - BLOB_UP_Y * size - GAP - H - TAIL, left = blob.x - W / 2;
  ctx.save();
  ctx.globalAlpha = bubble.alpha;
  ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(left, top, W, H, 12);
  ctx.moveTo(blob.x - 7, top + H); ctx.lineTo(blob.x, top + H + TAIL); ctx.lineTo(blob.x + 7, top + H);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.fillRect(blob.x - 6, top + H - 2, 12, 4);   // joins the tail to the box
  const image = drawings.image(bubble.id);
  if (image) drawCanvasIcon(ctx, image, blob.x - ICON / 2, top + (H - ICON) / 2, ICON);
  ctx.restore();
}
