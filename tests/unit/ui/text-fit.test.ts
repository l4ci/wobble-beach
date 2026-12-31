import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitText } from '../../../src/ui/components/text-fit';

/** A label clamped to two lines, whose longest word is `word` px wide at 24px font size in a 180px box. */
function clamped(word: number, words = true) {
  let size = 24;
  const el = {
    dataset: { fit: '', ...(words && { fitWords: '' }) }, clientWidth: 180, clientHeight: 60, scrollHeight: 60,
    get scrollWidth() { return Math.max(180, Math.ceil(word * size / 24)); },
    style: { removeProperty: () => { size = 24; }, setProperty: (_: string, value: string) => { size = parseFloat(value); } },
  };
  vi.stubGlobal('getComputedStyle', () => ({ width: '180px', fontSize: `${size}px`, webkitLineClamp: '2' }));
  vi.stubGlobal('document', { documentElement: {} });
  return { el: el as unknown as HTMLElement, size: () => size };
}

describe('a clamped label', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('shrinks until a word wider than its box fits (#3159)', () => {
    const label = clamped(270);
    fitText(label.el);
    expect(label.size()).toBe(16);
  });
  it('leaves a wide word alone without the opt-in: the tile names break it instead', () => {
    const label = clamped(270, false);
    fitText(label.el);
    expect(label.size()).toBe(24);
  });
  it('keeps its size when every word fits', () => {
    const label = clamped(120);
    fitText(label.el);
    expect(label.size()).toBe(24);
  });
});
