import { describe, expect, it } from 'vitest';
import { sequenceRng, seededRng, shuffle } from '../../../src/sim/rng';

describe('shuffle', () => {
  it('draws exactly n-1 numbers and yields a permutation', () => {
    const rng = sequenceRng([0.9, 0.5, 0.1, 0.7, 0.3, 0.2, 0.8]);
    const src = [0, 1, 2, 3, 4, 5, 6, 7];
    const out = shuffle(src, rng);
    expect(rng.count).toBe(src.length - 1);
    expect([...out].sort((a, b) => a - b)).toEqual(src);
    expect(src).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);   // Eingabe unverändert
  });
  it('draws nothing for fewer than two items', () => {
    const rng = sequenceRng([]);
    expect(shuffle([], rng)).toEqual([]);
    expect(shuffle([5], rng)).toEqual([5]);
  });
  it('is deterministic for a seed', () => {
    expect(shuffle([1, 2, 3, 4, 5], seededRng(3))).toEqual(shuffle([1, 2, 3, 4, 5], seededRng(3)));
  });
  it('reaches every permutation of 3 items with similar frequency', () => {
    const rng = seededRng(11), seen = new Map<string, number>();
    for (let i = 0; i < 6000; i++) { const k = shuffle([0, 1, 2], rng).join(); seen.set(k, (seen.get(k) ?? 0) + 1); }
    expect(seen.size).toBe(6);
    for (const c of seen.values()) expect(Math.abs(c - 1000)).toBeLessThan(150);
  });
});
