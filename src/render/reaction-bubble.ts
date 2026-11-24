import { BLOB_UP_Y } from '../config/constants';
import { REACTION_IDS, type ReactionId } from '../config/reactions';
import { drawCanvasIcon, prepareCanvasIcon } from './icons/canvas';
import { glyphs, registry } from './icons/reaction-registry';

/** What the canvas needs of a reaction bubble; `game/reactions` produces it. */
export interface BubbleView { id: ReactionId; /** Opacity 0..1. */ alpha: number }

const W = 46, H = 38, TAIL = 9, GAP = 30, ICON = 26;

/** Canvas images of the six reaction drawings, decoded once. A missing entry (not decoded yet, or failed) leaves the bubble empty. */
const images = new Map<ReactionId, HTMLImageElement>();
let ready: Promise<void> | null = null;

/** Longest the boot waits for the decodes; a drawing that is not ready by then shows once it is. */
export const BUBBLES_TIMEOUT_MS = 1500;

/** Decodes the six drawings. Idempotent; never rejects. The boot awaits it next to the participant marks. */
export function prepareReactionBubbles(): Promise<void> {
  ready ??= Promise.race([decodeAll(), new Promise<void>(resolve => { setTimeout(resolve, BUBBLES_TIMEOUT_MS); })]);
  return ready;
}

function decodeAll(): Promise<void> {
  return Promise.all(REACTION_IDS.map(id => {
    const iconId = glyphs.find(g => g.id === id)!.iconId;
    return prepareCanvasIcon(iconId, registry).then(image => { images.set(id, image); }, () => undefined);
  })).then(() => undefined);
}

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
  const image = images.get(bubble.id);
  if (image) drawCanvasIcon(ctx, image, blob.x - ICON / 2, top + (H - ICON) / 2, ICON);
  ctx.restore();
}
