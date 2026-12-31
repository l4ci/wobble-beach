import { afterEach, expect, it, vi } from 'vitest';
import { installTextFit } from '../../../src/ui/components/text-fit';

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
