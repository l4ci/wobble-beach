import { newMatchState } from './match';
import { clearMoves } from './moves-port';
import { clearTower } from './tower-port';
import type { MatchState } from './types';

/** -0, NaN and ±Infinity, which JSON would turn into 0 or null. A wrapper and not a bare string: names are strings too. */
interface BoxedNumber { float: string }
type Wire<T> = T extends number ? number | BoxedNumber : T extends object ? { [K in keyof T]: Wire<T[K]> } : T;

/** A `MatchState` that survives `JSON.stringify` bit for bit. Does not hold the rng: see `SeededRng.state`. */
export type MatchSnapshot = Wire<MatchState>;

type Tree = Record<string, unknown>;
const isTree = (v: unknown): v is Tree => typeof v === 'object' && v !== null;
const isBoxed = (v: Tree): boolean => typeof v.float === 'string';

function encode(v: unknown): unknown {
  if (typeof v === 'number') {
    if (Object.is(v, -0)) return { float: '-0' };
    return Number.isFinite(v) ? v : { float: String(v) };
  }
  if (Array.isArray(v)) return v.map(encode);
  if (isTree(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  return v;
}

function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode);
  if (!isTree(v)) return v;
  if (isBoxed(v)) return Number(v.float);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
}

/** Writes `from` into `to`, keeping every object and array that exists on both sides. */
function writeInto(to: Tree, from: Tree): void {
  if (Array.isArray(to) && Array.isArray(from)) to.length = from.length;
  for (const [k, v] of Object.entries(from)) {
    const held = to[k];
    if (isTree(v) && isTree(held)) writeInto(held, v);
    else to[k] = v;
  }
}

function clone(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(clone);
  if (isTree(v)) { const out: Tree = {}; for (const k of Object.keys(v)) out[k] = clone(v[k]); return out; }
  return v;
}

/** Same result as `writeInto` on a decoded snapshot, but straight from the live tree: no encode, no decode, `-0` and `NaN` pass as they are. */
function copyInto(to: Tree, from: Tree): void {
  if (Array.isArray(to) && Array.isArray(from)) to.length = from.length;
  for (const k of Object.keys(from)) {
    const v = from[k], held = to[k];
    if (isTree(v) && isTree(held)) copyInto(held, v);
    else to[k] = clone(v);
  }
}

/** Deep, JSON-able copy of `m`, cosmetics and trail included. */
export function snapshotMatch(m: MatchState): MatchSnapshot {
  return encode(m) as MatchSnapshot;
}

/** A copy writes the fields `from` has; the moves (#2982), the towers (#3000) and the counts per place (#3327) are the ones a match may lack. */
function dropOldState(to: MatchState, from: MatchState): void {
  if (!from.stats.places) delete to.stats.places;
  from.blobs.forEach((b, i) => { const held = to.blobs[i]; if (held && !b.mv) clearMoves(held); if (held && !b.tw) clearTower(held); });
}

/** Puts `s` back into `m` in place: `blobs`, `ball` and `trail` stay the objects the live getters hold. */
export function restoreMatch(m: MatchState, s: MatchSnapshot): void {
  const from = decode(s) as unknown as MatchState;
  dropOldState(m, from);
  writeInto(m as unknown as Tree, from as unknown as Tree);
}

/** What `restoreMatch(to, snapshotMatch(from))` does, without the JSON-shaped intermediate: for the hot prediction path. */
export function copyMatch(to: MatchState, from: MatchState): void {
  dropOldState(to, from);
  copyInto(to as unknown as Tree, from as unknown as Tree);
}

/**
 * Puts every simulation field of `m` into the state of a fresh `newMatchState`, keeping every object and array the live getters
 * hold (`blobs`, `ball`, `trail`, ...). Colours and names stay: they are no part of the checksum. Local and online starts both
 * use it, so nothing the menu, an earlier match or a bot left behind (frame, autoRestart, ball.ang, bot targets, ...) survives.
 */
export function resetMatchInPlace(m: MatchState): void {
  const [a, b] = m.blobs;
  copyMatch(m, newMatchState([[a.color, a.light], [b.color, b.light]], [a.name, b.name]));
}
