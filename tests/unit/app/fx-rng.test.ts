import { afterEach, expect, it, vi } from 'vitest';
import { createFxRng } from '../../../src/app/fx-rng';
import { seededRng } from '../../../src/sim/rng';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('uses an explicit seed reproducibly without drawing runtime entropy', () => {
  const entropy = vi.fn();
  vi.stubGlobal('crypto', { getRandomValues: entropy });
  const a = createFxRng(72), b = seededRng(72);
  expect(Array.from({ length: 20 }, () => a.next())).toEqual(Array.from({ length: 20 }, () => b.next()));
  expect(a.state()).toBe(b.state());
  expect(entropy).not.toHaveBeenCalled();
});

it('seeds production cosmetics once from independent entropy, leaving the simulation source untouched', () => {
  const sim = seededRng(44), before = sim.state();
  const sharedRandom = vi.spyOn(Math, 'random').mockImplementation(() => sim.next());
  const entropy = vi.fn((seed: Uint32Array) => { seed[0] = 912; return seed; });
  vi.stubGlobal('crypto', { getRandomValues: entropy });
  const fx = createFxRng(), expected = seededRng(912);
  expect(Array.from({ length: 100 }, () => fx.next())).toEqual(Array.from({ length: 100 }, () => expected.next()));
  expect(entropy).toHaveBeenCalledTimes(1);
  expect(sharedRandom).not.toHaveBeenCalled();
  expect(sim.state()).toBe(before);
});
