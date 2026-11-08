export interface Rng { next(): number }

export const mathRng: Rng = { next: () => Math.random() };

/** Fisher-Yates: a uniform permutation of a copy, drawing exactly n-1 numbers (none for n < 2), independent of the engine. */
export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); const x = a[i]!; a[i] = a[j]!; a[j] = x; }
  return a;
}

/** `state()` is a plain integer: it belongs next to a `MatchSnapshot`, because a restore does not rewind the rng. */
export interface SeededRng extends Rng { state(): number; seek(state: number): void }

/** mulberry32 */
export function seededRng(seed: number): SeededRng {
  let s = seed | 0;
  return {
    state: () => s,
    seek(state) { s = state; },
    next() {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

export interface SequenceRng extends Rng { readonly count: number }

/** Returns `values` in order; throws when exhausted. `count` = values consumed so far. */
export function sequenceRng(values: number[]): SequenceRng {
  const q = [...values];
  let count = 0;
  return {
    get count() { return count; },
    next() {
      const v = q.shift();
      if (v === undefined) throw new Error('sequenceRng exhausted');
      count++;
      return v;
    },
  };
}
