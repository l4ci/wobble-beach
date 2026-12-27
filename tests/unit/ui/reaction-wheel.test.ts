import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '../../../src/i18n';
import { mountReactionWheel } from '../../../src/ui/components/reaction-wheel';
import { stubDocument } from './fake-dom';

const glyph = vi.hoisted(() => ({ emoji: true }));
vi.mock('../../../src/render/reaction-glyph', async importOriginal => ({
  ...await importOriginal<object>(),
  reactionGlyph: (id: string) => ({ text: `<${id}>`, emoji: glyph.emoji }),
}));
const OPEN = { open: true, slot: null, waitMs: 0, x: 0, y: 0, touch: false, grid: false };

interface FakeEl {
  tagName: string; children: FakeEl[]; attrs: Map<string, string>; dataset: Record<string, string>; style: Record<string, string>;
  className: string; hidden: boolean; type: string; innerHTML: string; textContent: string;
  classList: { toggle(c: string, on?: boolean): void }; classes: Set<string>;
  append(...c: FakeEl[]): void; setAttribute(k: string, v: string): void; getAttribute(k: string): string | null;
  addEventListener(): void;
}
function el(tagName: string): FakeEl {
  const self: FakeEl = {
    tagName, children: [], attrs: new Map(), dataset: {}, style: {}, className: '', hidden: false, type: '', innerHTML: '', textContent: '',
    classes: new Set(), classList: { toggle(c, on) { if (on) self.classes.add(c); else self.classes.delete(c); } },
    append: (...c) => { self.children.push(...c); },
    setAttribute: (k, v) => { self.attrs.set(k, v); }, getAttribute: k => self.attrs.get(k) ?? null,
    addEventListener() {},
  };
  return self;
}

describe('reaction wheel slots (#2940)', () => {
  beforeEach(() => { stubDocument({ createElement: el }); });
  afterEach(() => { vi.unstubAllGlobals(); setLang('de'); glyph.emoji = true; });

  const mount = () => {
    const root = el('div');
    const wheel = mountReactionWheel(root as unknown as HTMLElement, () => {});
    return { wheel, slots: root.children[0].children.filter(c => c.className === 'reaction-slot') };
  };

  it.each(['de', 'en'] as const)('%s: each slot shows the emoji and is named by its localized reaction name', lang => {
    setLang(lang);
    const { wheel, slots } = mount();
    wheel.render(OPEN);
    expect(slots.map(s => s.textContent)).toEqual(['<thumbs>', '<laugh>', '<handshake>', '<sad>', '<wave>', '<target>']);
    expect(slots.some(s => s.classes.has('sign'))).toBe(false);
    const names = slots.map(s => s.getAttribute('aria-label'));
    expect(names).toEqual([t('reaction.thumbs'), t('reaction.laugh'), t('reaction.handshake'), t('reaction.sad'), t('reaction.wave'), t('reaction.target')]);
    expect(new Set(names).size).toBe(6);
  });

  it('marks a slot that shows the text sign, so it gets the text font and colour', () => {
    glyph.emoji = false;
    const { wheel, slots } = mount();
    wheel.render(OPEN);
    expect(slots.every(s => s.classes.has('sign'))).toBe(true);
  });
});
