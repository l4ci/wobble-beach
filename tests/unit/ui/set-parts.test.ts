import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { itemLabel } from '../../../src/ui/item-label';
import { paintItemThumbs, setPartsHtml, setPartsSpoken, type SetPart } from '../../../src/ui/cosmetic-tiles';

// #1765: shop and wardrobe set cards build their parts strip, spoken parts and thumbs through one module.
const parts: SetPart[] = [{ id: 'santahat', owned: true }, { id: 'santabeard', owned: false }];
const partSpans = (html: string) => [...html.matchAll(/<span class="shop-set-part(?: [a-z]+)?"[^>]*>.*?<\/canvas>(?:<span class="shop-set-mark"><\/span>)?<\/span>/g)].map(m => m[0]);

describe('setPartsHtml', () => {
  it('draws one titled thumb per part in order, hidden from screen readers, with a check mark on owned parts', () => {
    const html = setPartsHtml(parts, 'owned');
    expect(html.startsWith('<span class="shop-set-parts" aria-hidden="true">')).toBe(true);
    const [hat, beard] = partSpans(html);
    expect(hat).toBe(`<span class="shop-set-part owned" title="${itemLabel('santahat')}"><canvas class="ic" width="64" height="64" data-thumb="santahat"></canvas><span class="shop-set-mark"></span></span>`);
    expect(beard).toBe(`<span class="shop-set-part" title="${itemLabel('santabeard')}"><canvas class="ic" width="64" height="64" data-thumb="santabeard"></canvas></span>`);
  });

  it('dims the owned parts for the shop and the missing parts for the wardrobe; the check mark follows ownership', () => {
    const classes = (html: string) => partSpans(html).map(s => s.match(/class="([^"]*)"/)![1]);
    expect(classes(setPartsHtml(parts, 'owned'))).toEqual(['shop-set-part owned', 'shop-set-part']);
    expect(classes(setPartsHtml(parts, 'missing'))).toEqual(['shop-set-part', 'shop-set-part missing']);
    expect(partSpans(setPartsHtml(parts, 'missing')).map(s => s.includes('shop-set-mark'))).toEqual([true, false]);
  });

  it('styles both dimmed states with the same fade on the shared part class', () => {
    const css = readFileSync('src/styles/screens/profile-credits.css', 'utf8');
    expect(css).toMatch(/\.shop-set-part:is\(\.owned,\.missing\) canvas\{opacity:\.55\}/);
    expect(css).not.toMatch(/inv-set-part/);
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
