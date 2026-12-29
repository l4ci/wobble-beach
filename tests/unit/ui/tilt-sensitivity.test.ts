import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountRangeNumber } from '../../../src/ui/components/range-number';
import { fakeDom } from './fake-dom';

afterEach(() => vi.unstubAllGlobals());

describe('slider row', () => {
  function mount() {
    const made: { tag: string; el: HTMLElement }[] = [];
    const { root } = fakeDom({ extend: () => ({ replaceChildren() {} }) });
    const create = document.createElement.bind(document);
    document.createElement = ((tag: string) => { const el = create(tag); made.push({ tag, el }); return el; }) as typeof document.createElement;
    const onInput = vi.fn(), onChange = vi.fn();
    const row = mountRangeNumber(root, { sliderId: 's', labelId: 'l', min: 0, max: 10, onInput, onChange } as Parameters<typeof mountRangeNumber>[1]);
    return { row, made, onInput, onChange, of: (tag: string) => made.filter(m => m.tag === tag).map(m => m.el as HTMLInputElement) };
  }
  it('has one slider and shows its value; the number field is gone (#3074)', () => {
    const f = mount();
    f.row.render(7, 'Volume');
    expect(f.of('input').map(i => i.type)).toEqual(['range']);
    expect(f.of('output').map(o => o.textContent)).toEqual(['7']);
  });
});
