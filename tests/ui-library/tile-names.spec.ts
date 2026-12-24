import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';
import { LANGS } from '../../src/i18n';
import { pickTab } from '../visual/wardrobe-tabs';

// #1894, #2814: the wardrobe grids show every item name in full, never with an ellipsis. A long name gets smaller, down to 12px,
// before it takes a third line or a word breaks. Tiles of one row keep one height, and their prices sit on one line.

type Tile = { name: string; top: number; height: number; price: number | null; clipped: boolean; lines: number; size: number };

/** The smallest name text, in px at a 16px root (#2814). */
const NAME_MIN = 12;

/** The case alone in the page at a phone size; the library's viewport list has no 360 px preset. */
async function open(page: Page, id: string, locale: string, viewport: string): Promise<void> {
  const [width, height] = viewport.split('x').map(Number) as [number, number];
  await page.setViewportSize({ width, height });
  await navigateCase(page, id, { frame: true, query: `&locale=${locale}&verify=off` });
}

/** Every tile of `grid`: its name, whether the name is cut, and the row facts. */
const tiles = (page: Page, grid: string, tile: string, price: string) => page.locator(grid).evaluate((el, [tile, price]) => {
  return [...el.querySelectorAll<HTMLElement>(tile)].filter(t => t.getClientRects().length).map((t): Tile => {
    const b = t.querySelector<HTMLElement>('.cosmetic-name > b, .inv-main > b')!, r = t.getBoundingClientRect();
    const p = t.querySelector<HTMLElement>(price), line = parseFloat(getComputedStyle(b).lineHeight);
    return {
      name: b.textContent ?? '', top: r.top, height: r.height, price: p ? p.getBoundingClientRect().top : null,
      // Cut: the text is wider than its box (the old one-line ellipsis), or the box leaves the tile.
      clipped: b.scrollWidth > b.clientWidth + 0.5 || (n => n.left < r.left || n.right > r.right || n.bottom > r.bottom)(b.getBoundingClientRect()),
      lines: Math.round(b.getBoundingClientRect().height / line), size: parseFloat(getComputedStyle(b).fontSize),
    };
  });
}, [tile, price] as const);

function check(found: Tile[], label: string) {
  expect(found.length, `${label}: tiles`).toBeGreaterThan(0);
  expect(found.filter(t => t.clipped).map(t => t.name), `${label}: cut names`).toEqual([]);
  expect(found.filter(t => t.size < NAME_MIN).map(t => `${t.name} ${t.size}px`), `${label}: names under ${NAME_MIN}px`).toEqual([]);
  expect(found.filter(t => t.lines > 2 && t.size > NAME_MIN).map(t => `${t.name} ${t.size}px`), `${label}: names over two lines that could be smaller`).toEqual([]);
  const rows = new Map<number, Tile[]>();
  for (const t of found) rows.set(Math.round(t.top), [...rows.get(Math.round(t.top)) ?? [], t]);
  for (const [top, row] of rows) {
    const heights = row.map(t => Math.round(t.height)), prices = row.flatMap(t => t.price === null ? [] : [Math.round(t.price)]);
    expect(Math.max(...heights) - Math.min(...heights), `${label}: row at ${top}px keeps one height (${row.map(t => t.name).join(' | ')})`).toBe(0);
    // A set's two prices may wrap; their baseline then moves the price by at most 1px.
    if (prices.length) expect(Math.max(...prices) - Math.min(...prices), `${label}: row at ${top}px keeps its prices on one line (${row.map(t => t.name).join(' | ')})`).toBeLessThanOrEqual(1);
  }
}

const VIEWPORTS = ['320x568', '360x800', '390x844'];
const SHOWCASES = ['wardrobe-new', 'wardrobe-seasonal', 'wardrobe-sets'];

for (const locale of ['en', 'de']) for (const viewport of VIEWPORTS) {
  test(`wardrobe showcase grid names are readable in full at ${viewport} (${locale})`, async ({ page }) => {
    for (const id of SHOWCASES) {
      await open(page, id, locale, viewport);
      if (id === 'wardrobe-sets') await page.locator('#inv-cats [data-chip="sets"]').click();
      check(await tiles(page, '#inv-grid', '.inv-tile', '.item-foot-price'), `${id} ${viewport} ${locale}`);
    }
  });

  test(`wardrobe grid names are readable in full in every category at ${viewport} (${locale})`, async ({ page }) => {
    await open(page, 'wardrobe-categories', locale, viewport);
    const ids = (row: string) => page.locator(`${row} [data-chip]`).evaluateAll(els => els.map(el => (el as HTMLElement).dataset.chip!));
    // Level 1 entries (Wobble itself opens its second row), then every Wobble category (#2608).
    const first = (await ids('#inv-cats')).filter(id => id !== 'wobble');
    await pickTab(page, 'wobble');
    const chips = [...first, ...await ids('#inv-subcats')];
    expect(chips.length, 'wardrobe categories').toBeGreaterThan(1);
    for (const chip of chips) {
      await pickTab(page, chip);
      await expect(page.locator(`#inv-cats [data-chip="${chip}"], #inv-subcats [data-chip="${chip}"]`)).toHaveAttribute('aria-selected', 'true');
      check(await tiles(page, '#inv-grid', '.inv-tile', '.inv-lock'), `wardrobe ${chip} ${viewport} ${locale}`);
    }
  });
}

/** Faults of the names and prices in the grid as shown (#2814). A word is broken when its letters stand on more than one line; that is allowed
 * only for a word wider than the tile at 12px. A hyphen the name itself has is a place to wrap. */
const nameFaults = (page: Page) => page.locator('#inv-grid').evaluate((grid, min) => {
  const faults: string[] = [], rows = new Map<number, number[]>();
  let names = 0;
  for (const tile of grid.querySelectorAll<HTMLElement>('.inv-tile')) {
    const b = tile.querySelector<HTMLElement>('.cosmetic-name b'), main = tile.querySelector<HTMLElement>('.inv-main');
    if (!b || !main || !tile.getClientRects().length) continue;
    names++;
    const css = getComputedStyle(b), text = b.firstChild as Text, name = text.data.replaceAll('\u00ad', '');
    const t = tile.getBoundingClientRect(), box = b.getBoundingClientRect();
    if (parseFloat(css.fontSize) < min) faults.push(`${name}: ${css.fontSize}`);
    if (b.scrollWidth > b.clientWidth + 1 || css.webkitLineClamp !== 'none' || css.textOverflow === 'ellipsis' || box.left < t.left || box.right > t.right || box.bottom > t.bottom) faults.push(`${name}: cut`);
    for (const word of text.data.matchAll(/[^\s-]+-?/g)) {
      const tops = new Set<number>();
      for (let i = word.index; i < word.index + word[0].length; i++) {
        if (text.data[i] === '\u00ad') continue;
        const letter = document.createRange();
        letter.setStart(text, i); letter.setEnd(text, i + 1);
        tops.add(Math.round(letter.getBoundingClientRect().top));
      }
      if (tops.size < 2) continue;
      const probe = b.cloneNode() as HTMLElement;
      probe.textContent = word[0].replaceAll('\u00ad', '');
      probe.style.cssText = `position:absolute;display:block;width:max-content;max-width:none;white-space:nowrap;font-size:${min}px`;
      b.after(probe);
      const need = parseFloat(getComputedStyle(probe).width);
      probe.remove();
      if (need <= parseFloat(getComputedStyle(main).width) - 0.1) faults.push(`${name}: broken inside ${probe.textContent}`);
    }
    const price = tile.querySelector<HTMLElement>('.inv-lock, .inv-set-prices > span');
    if (!price) continue;
    // An empty inline block sits on the baseline of the price text.
    const mark = document.createElement('i');
    mark.style.cssText = 'display:inline-block;width:0;height:0';
    price.prepend(mark);
    const top = Math.round(t.top);
    rows.set(top, [...rows.get(top) ?? [], mark.getBoundingClientRect().bottom]);
    mark.remove();
  }
  for (const [top, prices] of rows) if (Math.max(...prices) - Math.min(...prices) > 0.5) faults.push(`row at ${top}px: price baselines ${prices.map(p => p.toFixed(1)).join(', ')}`);
  return { names, faults };
}, NAME_MIN);

for (const locale of LANGS) test(`every wardrobe name is whole and the prices of a row share one baseline (${locale})`, async ({ page }) => {
  await open(page, 'wardrobe-categories', locale, '1280x800');
  await pickTab(page, 'wobble');
  const chips = await page.locator('#inv-cats [data-chip]:not([data-chip="wobble"]), #inv-subcats [data-chip]').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.chip!));
  expect(chips.length, 'wardrobe tabs').toBeGreaterThan(8);
  for (const viewport of ['1280x800', '844x390', '390x844']) {
    const [width, height] = viewport.split('x').map(Number) as [number, number];
    await page.setViewportSize({ width, height });
    for (const chip of chips) {
      await pickTab(page, chip);
      await expect(page.locator(`#inv-cats [data-chip="${chip}"], #inv-subcats [data-chip="${chip}"]`)).toHaveAttribute('aria-selected', 'true');
      // The grid sizes its names once the resize reaches it.
      await expect.poll(async () => (await nameFaults(page)).faults, { message: `${chip} ${viewport} ${locale}`, timeout: 1500 }).toEqual([]);
      expect((await nameFaults(page)).names, `${chip} ${viewport} ${locale}: names`).toBeGreaterThan(0);
    }
  }
});
