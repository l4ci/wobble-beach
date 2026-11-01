import { describe, expect, it } from 'vitest';
import { randomName } from '../../../src/data/names';

const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

describe('randomName', () => {
  it('randomName(seeded) is deterministic and ≤18 chars', () => {
    for (let s = 1; s <= 50; s++) {
      const a = randomName(lcg(s)), b = randomName(lcg(s));
      expect(a).toBe(b);
      expect(a.length).toBeLessThanOrEqual(18);
      expect(a.length).toBeGreaterThan(0);
    }
  });
});

// Legacy randomName draws: r, then 2 picks (adjective/title/suffix paths) or 1 pick (fixed path).
describe('randomName draw count', () => {
  const counted = (first: number) => {
    let calls = 0;
    const rand = () => { calls++; return calls === 1 ? first : 0.5; };
    randomName(rand);
    return calls;
  };
  it.each([
    ['adjective (r<0.4)', 0.1, 3],
    ['title (r<0.7)', 0.5, 3],
    ['fixed (r<0.88)', 0.8, 2],
    ['suffix (r>=0.88)', 0.95, 3],
  ])('%s consumes the legacy number of rand calls', (_n, first, expected) => {
    expect(counted(first)).toBe(expected);
  });
});
