import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { itemLabel } from '../../../src/ui/item-label';
import { paintItemThumbs, setThumbHtml, setRarityItem, setPartsSpoken, type SetPart } from '../../../src/ui/cosmetic-tiles';

// #1765: wardrobe set cards share their composed preview, rarity and spoken ownership list.
const parts: SetPart[] = [{ id: 'santahat', owned: true }, { id: 'santabeard', owned: false }];
describe('set previews', () => {
  it('previews all members together on one canvas, independent of ownership', () => {
    expect(setThumbHtml(parts.map(p => p.id))).toBe('<canvas class="ic" width="64" height="64" data-set-thumb="santahat santabeard" aria-hidden="true"></canvas>');
  });
  it('derives rarity from the rarest member, not the first or the missing members', () => {
    expect(setRarityItem(['santahat', 'santaoutfit', 'santabeard'])).toBe('santaoutfit');
    expect(setRarityItem(['santaoutfit', 'santahat'])).toBe('santaoutfit');
    expect(setRarityItem(['unknown'])).toBe('');
  });
});

describe('setPartsSpoken', () => {
  it('names each part with its state, in strip order', () => {
    expect(setPartsSpoken(parts)).toEqual([
      `${itemLabel('santahat')}: ${t('screens.shop.owned')}`, `${itemLabel('santabeard')}: ${t('screens.shop.notOwned')}`,
    ]);
  });
});

describe('paintItemThumbs', () => {
  afterEach(() => vi.unstubAllGlobals());
  const canvas = (laidOut: number) => ({ width: 64, height: 64, dataset: { thumb: 'santahat' }, getBoundingClientRect: () => ({ width: laidOut }), getContext: () => null });
  const root = (...cvs: ReturnType<typeof canvas>[]) => ({ querySelectorAll: (sel: string) => (sel === 'canvas[data-thumb]' ? cvs : []) }) as unknown as ParentNode;

  it('sizes every thumb to the fixed CSS size, or to its laid-out width, times the pixel ratio capped at 2', () => {
    vi.stubGlobal('devicePixelRatio', 3);
    const fixed = canvas(56), measured = canvas(56);
    paintItemThumbs(root(fixed), 'Blau', 64);
    paintItemThumbs(root(measured), 'Blau');
    expect([fixed.width, fixed.height]).toEqual([128, 128]);
    expect([measured.width, measured.height]).toEqual([112, 112]);
  });
});
