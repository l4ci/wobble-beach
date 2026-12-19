import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';
import { pickTab } from '../visual/wardrobe-tabs';

// #1894: on a phone the three-column showcase and category grids show every item name in full (a second line, never an
// ellipsis), in English and German. Tiles of one row keep one height, and their prices sit on one line.

type Tile = { name: string; top: number; height: number; price: number | null; clipped: boolean; lines: number };

/** German names that need a third line at some phone width: a row holding one keeps one height, but its prices
 * sit one line apart. The maintainer kept these names (#1894); any other name fits two lines. */
const THREE_LINES = ['Rettungs\u00adschwimmer\u00adanzug', 'Taucherbrille mit Schnorchel', 'Weißer Weihnachts\u00adbart'];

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
      lines: Math.round(b.getBoundingClientRect().height / line),
    };
  });
}, [tile, price] as const);

function check(found: Tile[], label: string) {
  expect(found.length, `${label}: tiles`).toBeGreaterThan(0);
  expect(found.filter(t => t.clipped).map(t => t.name), `${label}: cut names`).toEqual([]);
  expect(found.filter(t => t.lines > 2 && !THREE_LINES.includes(t.name)).map(t => t.name), `${label}: names over two lines`).toEqual([]);
  const rows = new Map<number, Tile[]>();
  for (const t of found) rows.set(Math.round(t.top), [...rows.get(Math.round(t.top)) ?? [], t]);
  for (const [top, row] of rows) {
    const heights = row.map(t => Math.round(t.height)), prices = row.flatMap(t => t.price === null ? [] : [Math.round(t.price)]);
    expect(Math.max(...heights) - Math.min(...heights), `${label}: row at ${top}px keeps one height (${row.map(t => t.name).join(' | ')})`).toBe(0);
    // A set's two prices may wrap; their baseline then moves the price by at most 1px.
    if (prices.length && row.every(t => t.lines <= 2)) expect(Math.max(...prices) - Math.min(...prices), `${label}: row at ${top}px keeps its prices on one line (${row.map(t => t.name).join(' | ')})`).toBeLessThanOrEqual(1);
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
