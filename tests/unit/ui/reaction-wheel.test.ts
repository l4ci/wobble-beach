import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '../../../src/i18n';
import { mountReactionWheel } from '../../../src/ui/components/reaction-wheel';
import { stubDocument } from './fake-dom';

interface FakeEl {
  tagName: string; children: FakeEl[]; attrs: Map<string, string>; dataset: Record<string, string>; style: Record<string, string>;
  className: string; hidden: boolean; type: string; innerHTML: string; textContent: string;
  classList: { toggle(c: string, on?: boolean): void };
  append(...c: FakeEl[]): void; setAttribute(k: string, v: string): void; getAttribute(k: string): string | null;
  addEventListener(): void;
}
function el(tagName: string): FakeEl {
  const self: FakeEl = {
    tagName, children: [], attrs: new Map(), dataset: {}, style: {}, className: '', hidden: false, type: '', innerHTML: '', textContent: '',
    classList: { toggle() {} },
    append: (...c) => { self.children.push(...c); },
    setAttribute: (k, v) => { self.attrs.set(k, v); }, getAttribute: k => self.attrs.get(k) ?? null,
    addEventListener() {},
  };
  return self;
}

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

describe('reaction wheel slots (#1107 slice 5)', () => {
  beforeEach(() => { stubDocument({ createElement: el }); });
  afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });

  it.each(['de', 'en'] as const)('%s: each slot shows a drawing and is named by its localized reaction name', lang => {
    setLang(lang);
    const root = el('div');
    mountReactionWheel(root as unknown as HTMLElement, () => {});
    const slots = root.children[0].children.filter(c => c.className === 'reaction-slot');
    expect(slots).toHaveLength(6);
    const names = slots.map(s => s.getAttribute('aria-label'));
    expect(names).toEqual([t('reaction.thumbs'), t('reaction.laugh'), t('reaction.handshake'), t('reaction.sad'), t('reaction.wave'), t('reaction.target')]);
    expect(new Set(names).size).toBe(6);
    for (const s of slots) {
      expect(s.innerHTML).toMatch(/^<svg /);
      expect(s.innerHTML).toContain('aria-hidden="true"');
      expect(EMOJI.test(s.innerHTML + s.textContent)).toBe(false);
    }
  });
});
