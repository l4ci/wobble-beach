import { afterEach, describe, expect, it, vi } from 'vitest';
import { menuZoom } from '../../../src/ui/zoom';
import { ElementFake } from './fake-dom';

/** A parent chain of fakes, outermost first; each level names its id and computed `zoom`. Returns the innermost element. */
function chain(...levels: Array<{ id?: string; zoom?: string }>): Element {
  const zooms = new Map<ElementFake, string>();
  let parent: ElementFake | null = null;
  for (const level of levels) {
    const el = new ElementFake(); el.id = level.id ?? '';
    // `closest('#id')` along the parent chain, so the check does not depend on how the walk finds the menu.
    Object.assign(el, { closest: (sel: string) => { for (let n: ElementFake | null = el; n; n = n.parentElement) if (`#${n.id}` === sel) return n; return null; } });
    if (level.zoom) zooms.set(el, level.zoom);
    parent?.appendChild(el); parent = el;
  }
  vi.stubGlobal('getComputedStyle', (el: ElementFake) => ({ zoom: zooms.get(el) ?? '1' }));
  return parent as unknown as Element;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('menuZoom', () => {
  it('multiplies the zoom of a nested home block into the menu zoom (#2724)', () => {
    // #menu zoom 1.6, #m-brand zoom --home-k / --ui-scale = 1.44 / 1.6 = 0.9: lengths inside the block are multiplied by 1.44.
    const tip = chain({ id: 'body' }, { id: 'menu', zoom: '1.6' }, { id: 'm-brand', zoom: '0.9' }, {}, { id: 'helptip-1' });
    expect(menuZoom(tip)).toBeCloseTo(1.44, 6);
  });

  it('is the menu zoom for an element directly in the menu', () => {
    expect(menuZoom(chain({ id: 'body' }, { id: 'menu', zoom: '1.6' }, {}, { id: 'list' }))).toBeCloseTo(1.6, 6);
  });

  it('ignores zoom above the menu and is 1 outside it', () => {
    expect(menuZoom(chain({ id: 'body', zoom: '2' }, { id: 'menu', zoom: '1.25' }, { id: 'x' }))).toBeCloseTo(1.25, 6);
    expect(menuZoom(chain({ id: 'body' }, { id: 'tip', zoom: '1.5' }))).toBe(1);
  });

  it('is 1 at factor 1, and an unreadable zoom (a browser without CSS zoom) counts as 1', () => {
    expect(menuZoom(chain({ id: 'menu' }, { id: 'm-step1' }, { id: 'x' }))).toBe(1);
    const el = chain({ id: 'menu', zoom: '' }, { id: 'm-step1', zoom: '' }, { id: 'x' });
    vi.stubGlobal('getComputedStyle', () => ({}));
    expect(menuZoom(el)).toBe(1);
  });
});
