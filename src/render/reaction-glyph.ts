import { REACTION_EMOJI, REACTION_IDS, REACTION_SIGNS, type ReactionId } from '../config/reactions';

/** What a reaction shows on this device: its emoji, or the text sign where the device has no colour picture of it. */
export interface ReactionGlyph { text: string; emoji: boolean }

/** Canvas font of the emojis; the wheel names the same families in `reactions.css`. */
export const EMOJI_FONT = (size: number): string => `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

const CELL = 40, SIZE = 28;
/** Channel spread from which a pixel counts as coloured, and how many of a cell's pixels must be: well above antialiasing noise. */
const SPREAD = 48, COLOURED = 60;

/** Known patch beside the emojis, and how far a channel may read back from it: some browsers add small noise to canvas reads. */
const PATCH = [200, 80, 20], NOISE = 24;

/**
 * Reactions the device draws in colour. All are drawn black on one small canvas: a text font and the empty box of a missing
 * glyph stay black, an emoji font brings its own colours. That tells them apart in every browser, whatever its box looks like.
 * Null when the canvas cannot be read back: a privacy setting may throw, or return blank pixels that the patch gives away.
 */
function colouredReactions(): ReadonlySet<ReactionId> | null {
  const canvas = document.createElement('canvas'), emojis = CELL * REACTION_IDS.length;
  canvas.width = emojis + CELL; canvas.height = CELL;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.font = EMOJI_FONT(SIZE); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#000';
  REACTION_IDS.forEach((id, k) => { ctx.fillText(REACTION_EMOJI[id], CELL * (k + .5), CELL / 2); });
  ctx.fillStyle = '#c85014';   // PATCH
  ctx.fillRect(emojis, 0, CELL, CELL);
  let data: Uint8ClampedArray;
  try { ({ data } = ctx.getImageData(0, 0, canvas.width, CELL)); } catch { return null; }
  const patch = (canvas.width * CELL / 2 + emojis + CELL / 2) * 4;
  if (data[patch + 3] < 255 - NOISE || PATCH.some((channel, k) => Math.abs(data[patch + k] - channel) > NOISE)) return null;
  const coloured = REACTION_IDS.map(() => 0);
  for (let i = 0; i < data.length; i += 4) {
    const cell = Math.floor(i / 4 % canvas.width / CELL);
    const spread = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
    if (cell < coloured.length && data[i + 3] > 128 && spread > SPREAD) coloured[cell]++;
  }
  return new Set(REACTION_IDS.filter((_, k) => coloured[k] >= COLOURED));
}

/** Test builds show the signs, so reference images do not depend on the emoji font of a system; `?wbemoji=1` shows the emojis. */
const signsOnly = (): boolean => typeof __WB_DEBUG_HOOK__ !== 'undefined' && __WB_DEBUG_HOOK__ && !new URLSearchParams(location.search).has('wbemoji');

let native: ReadonlySet<ReactionId> | null = null;

/** The glyph of a reaction; the device is asked once, on the first reaction shown or offered. Unreadable means emojis: almost every device has them. */
export function reactionGlyph(id: ReactionId): ReactionGlyph {
  native ??= signsOnly() ? new Set() : colouredReactions() ?? new Set(REACTION_IDS);
  return native.has(id) ? { text: REACTION_EMOJI[id], emoji: true } : { text: REACTION_SIGNS[id], emoji: false };
}
