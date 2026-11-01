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
