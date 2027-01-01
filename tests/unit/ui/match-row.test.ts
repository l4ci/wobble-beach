import { afterEach, expect, it, vi } from 'vitest';
import { lazyRowLooks } from '../../../src/ui/components/match-row';
import { drawFigures } from '../../../src/ui/components/figure-canvases';

vi.mock('../../../src/ui/components/figure-canvases', () => ({ drawFigures: vi.fn(() => ({ disconnect: vi.fn() })) }));
afterEach(() => vi.unstubAllGlobals());

it('draws the figures of a row only once it comes into view, and only once (#3261)', () => {
  let tell!: (entries: { isIntersecting: boolean; target: unknown }[]) => void;
  const watched = new Set<unknown>();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof tell) { tell = callback; }
    observe(target: unknown): void { watched.add(target); }
    unobserve(target: unknown): void { watched.delete(target); }
    disconnect(): void { watched.clear(); }
  });
  const slots = ['first', 'second'].map(name => ({ querySelectorAll: () => [`${name}-a`, `${name}-b`] }));
  const looks = [['one'], ['two']] as never;
  const stop = lazyRowLooks({ querySelectorAll: () => slots } as never, looks);
  expect(drawFigures).not.toHaveBeenCalled();
  tell([{ isIntersecting: false, target: slots[0] }, { isIntersecting: true, target: slots[1] }]);
  expect(drawFigures).toHaveBeenCalledExactlyOnceWith(['second-a', 'second-b'], ['two']);
  expect([...watched]).toEqual([slots[0]]);
  stop();
  expect(watched.size).toBe(0);
});
