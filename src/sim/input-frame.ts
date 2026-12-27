import { mix } from './checksum';
import { AXIS_STEPS } from './input-grid';
import type { InputFrame } from './types';

/**
 * Owner of the `InputFrame` field list. Hash, compare, wire copy and replay flags all ask here,
 * so a new field has one place to land (and `InputFrame` itself in `types.ts`).
 */

/** One field: its idle value, its number in the hash, its JSON-stable copy. */
type Field<V> = { idle: V; num: (v: V) => number; canon: (v: V) => V };
const flag: Field<boolean> = { idle: false, num: v => v ? 1 : 0, canon: v => v };
/**
 * Every `InputFrame` field, in hash order. `satisfies` makes a missing (or extra) field a compile error.
 * `+ 0` makes -0 a 0: a JSON wire loses that sign, which is no forgery. NaN stands for a null `dragX`, `mix` writes it canonically.
 */
const FIELDS = {
  left: flag,
  right: flag,
  axis: { idle: 0, num: v => v + 0, canon: v => v + 0 } as Field<number>,
  jump: flag,
  jumpPressed: flag,
  dragX: { idle: null, num: v => v === null ? NaN : v + 0, canon: v => v === null ? null : v + 0 } as Field<number | null>,
} satisfies { [K in Exclude<keyof InputFrame, 'crouch' | 'dive'>]: Field<InputFrame[K]> };   // the playtest moves (#2982) are absent in every other match
type Key = keyof typeof FIELDS;
const KEYS = Object.keys(FIELDS) as Key[];
const field = <K extends Key>(k: K): Field<InputFrame[K]> => FIELDS[k] as unknown as Field<InputFrame[K]>;

/** What both sides play for the ticks before the first sampled frame arrives. */
export const IDLE: Readonly<InputFrame> = Object.freeze(Object.fromEntries(KEYS.map(k => [k, FIELDS[k].idle]))) as InputFrame;

/** Crouch and dive of a playtest match (#2982) as bits; 0 in every other match, whose frames, hashes and logs stay as they were. */
const moveBits = (f: InputFrame): number => (f.crouch ? 16 : 0) | (f.dive ? 32 : 0);
const withMoves = (f: InputFrame, bits: number): InputFrame => bits & 48 ? { ...f, ...(bits & 16 ? { crouch: true } : {}), ...(bits & 32 ? { dive: true } : {}) } : f;

export const equal = (a: InputFrame, b: InputFrame): boolean => KEYS.every(k => a[k] === b[k]) && moveBits(a) === moveBits(b);

export function mixHash(hash: number, f: InputFrame): number {
  let h = hash;
  for (const k of KEYS) h = mix(h, field(k).num(f[k]));
  const moves = moveBits(f);
  return moves ? mix(h, moves) : h;
}

/** A copy that a JSON round trip leaves equal: `-0` becomes `0`. Only the listed fields: extra keys do not survive. */
export const canonical = (f: InputFrame): InputFrame =>
  withMoves(Object.fromEntries(KEYS.map(k => [k, field(k).canon(f[k])])) as unknown as InputFrame, moveBits(f));

/** The boolean fields as bits for the replay codec: left 1, right 2, jump 4, jumpPressed 8; crouch 16, dive 32 (playtest only). */
export const flagsOf = (f: InputFrame): number => (f.left ? 1 : 0) | (f.right ? 2 : 0) | (f.jump ? 4 : 0) | (f.jumpPressed ? 8 : 0) | moveBits(f);
export const FLAGS_MAX = 63;

export const fromFlags = (flags: number, axis: number, dragX: number | null): InputFrame =>
  withMoves({ left: !!(flags & 1), right: !!(flags & 2), axis, jump: !!(flags & 4), jumpPressed: !!(flags & 8), dragX }, flags);

/** A pointer far outside the 800 px view is still a valid drag; this only bounds what a forged frame can inject. */
export const DRAG_LIMIT = 10_000;

/** Whether untrusted data is a frame a current build could have sampled (`input/sample.ts` snaps both analog fields): `axis` on the 1/1024 grid within -1..1, `dragX` a whole-pixel view position. */
export const isFrame = (v: unknown): v is InputFrame => {
  if (typeof v !== 'object' || v === null) return false;
  const f = v as Record<string, unknown>;
  return typeof f.left === 'boolean' && typeof f.right === 'boolean' && typeof f.jump === 'boolean' && typeof f.jumpPressed === 'boolean'
    && (f.crouch === undefined || f.crouch === true) && (f.dive === undefined || f.dive === true)
    && typeof f.axis === 'number' && f.axis >= -1 && f.axis <= 1 && Number.isInteger(f.axis * AXIS_STEPS)
    && (f.dragX === null || (Number.isInteger(f.dragX) && Math.abs(f.dragX as number) <= DRAG_LIMIT));
};
