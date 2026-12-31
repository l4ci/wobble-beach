import { afterEach, expect, it, vi } from 'vitest';
import { fitText, installTextFit } from '../../../src/ui/components/text-fit';

afterEach(() => vi.unstubAllGlobals());

it('measures no label while the menu is hidden and fits all of them when it comes back (#3160)', () => {
  let mutated = () => {}, frame = () => {}, hidden = false;
  class Observer { constructor(run: () => void) { mutated = run; } observe() {} disconnect() {} }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('MutationObserver', Observer);
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => { frame = run; return 1; });
  vi.stubGlobal('document', { fonts: { addEventListener() {} } });
  const labels = vi.fn(() => []);
  installTextFit({ classList: { contains: (name: string) => name === 'hidden' && hidden }, querySelectorAll: labels } as unknown as HTMLElement);
  const change = () => { labels.mockClear(); frame = () => {}; mutated(); frame(); return labels.mock.calls.length; };
  expect(change()).toBe(1);
  hidden = true; expect(change()).toBe(0);
  hidden = false; expect(change()).toBe(1);
});

it.each([[270, 16], [120, 24]])('sizes a clamped label so that its longest word of %i px fits (#3159)', (word, expected) => {
  let size = 24;
  const label = {
    dataset: { fit: '' }, clientWidth: 180, clientHeight: 60, scrollHeight: 60,
    get scrollWidth() { return Math.max(180, Math.ceil(word * size / 24)); },
    style: { removeProperty: () => { size = 24; }, setProperty: (_: string, value: string) => { size = parseFloat(value); } },
  };
  vi.stubGlobal('getComputedStyle', () => ({ width: '180px', fontSize: `${size}px`, webkitLineClamp: '2' }));
  vi.stubGlobal('document', { documentElement: {} });
  fitText(label as unknown as HTMLElement);
  expect(size).toBe(expected);
});
