import { mix } from './checksum';
import type { InputFrame } from './types';

/**
 * Owner of the `InputFrame` field list. Hash, compare, wire copy and replay flags all ask here,
 * so a new field has one place to land (and `InputFrame` itself in `types.ts`).
 */

/** What both sides play for the ticks before the first sampled frame arrives. */
export const IDLE: Readonly<InputFrame> = Object.freeze({ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null });

export const equal = (a: InputFrame, b: InputFrame): boolean =>
  a.left === b.left && a.right === b.right && a.axis === b.axis && a.jump === b.jump && a.jumpPressed === b.jumpPressed && a.dragX === b.dragX;

/** `+ 0` makes -0 a 0: a JSON wire loses that sign, which is no forgery. NaN stands for a null `dragX`, `mix` writes it canonically. */
export function mixHash(hash: number, f: InputFrame): number {
  return [f.left ? 1 : 0, f.right ? 1 : 0, f.axis + 0, f.jump ? 1 : 0, f.jumpPressed ? 1 : 0, f.dragX === null ? NaN : f.dragX + 0].reduce(mix, hash);
}

/** A copy that a JSON round trip leaves equal: `-0` becomes `0`. */
export const canonical = (f: InputFrame): InputFrame => ({ ...f, axis: f.axis + 0, dragX: f.dragX === null ? null : f.dragX + 0 });

/** The boolean fields as bits for the replay codec: left 1, right 2, jump 4, jumpPressed 8. */
export const flagsOf = (f: InputFrame): number => (f.left ? 1 : 0) | (f.right ? 2 : 0) | (f.jump ? 4 : 0) | (f.jumpPressed ? 8 : 0);
export const FLAGS_MAX = 15;

export const fromFlags = (flags: number, axis: number, dragX: number | null): InputFrame =>
  ({ left: !!(flags & 1), right: !!(flags & 2), axis, jump: !!(flags & 4), jumpPressed: !!(flags & 8), dragX });

/** A pointer far outside the 800 px view is still a valid drag; this only bounds what a forged frame can inject. */
const DRAG_LIMIT = 10_000;

/** Whether untrusted data is a frame a current build could have sampled: `axis` within -1..1, `dragX` a finite view position. */
export const isFrame = (v: unknown): v is InputFrame => {
  if (typeof v !== 'object' || v === null) return false;
  const f = v as Record<string, unknown>;
  return typeof f.left === 'boolean' && typeof f.right === 'boolean' && typeof f.jump === 'boolean' && typeof f.jumpPressed === 'boolean'
    && typeof f.axis === 'number' && f.axis >= -1 && f.axis <= 1
    && (f.dragX === null || (typeof f.dragX === 'number' && Number.isFinite(f.dragX) && Math.abs(f.dragX) <= DRAG_LIMIT));
};
