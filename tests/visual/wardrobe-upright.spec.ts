// The wardrobe on a screen held upright (#2934): one category row, a sheet with two heights, and a choice that is never covered.
import { expect, test, type Page } from '../support/test';
import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { PRESETS, unlockedWardrobe } from './presets';
import { editProfiles } from './seed-save';
import { pickTab } from './wardrobe-tabs';

const RICH = editProfiles(unlockedWardrobe(PRESETS.playerInventory), p => ({ ...p, stats: { ...(p.stats as object), gold: 5000, goldEarned: 5000 } }));

async function open(page: Page, width: number, height: number, { preset = RICH, motion = 'reduce' as 'reduce' | 'no-preference' } = {}): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: motion });
  await seedPage(page, { preset, clock: new Date('2026-12-01T12:00:00Z') });
  await page.goto('/dist/index.html?wbdebug=1');
  await settleHome(page);
  await page.click('#m-inv1');
  await expect(page.locator('#inv-pull')).toBeVisible();
}
const tall = (page: Page) => page.locator('#m-inventory.inv-tall');
const chosenPart = '#inv-grid .inv-tile.picked';
const measure = (page: Page) => page.evaluate(() => {
  const box = (q: string) => document.querySelector(q)!.getBoundingClientRect();
  const grid = box('#inv-grid'), foot = box('#inv-foot'), end = foot.height ? foot.top : innerHeight;
  const tiles = [...document.querySelectorAll('#inv-grid .inv-tile')].map(t => t.getBoundingClientRect());
  const picked = document.querySelector('#inv-grid .inv-tile.picked')?.getBoundingClientRect();
  return { whole: tiles.filter(t => t.top >= grid.top - 1 && t.bottom <= Math.min(end, grid.bottom) + 1).length, sheet: box('#cardwrap').top, sheetEnd: box('#cardwrap').bottom,
    scroll: document.querySelector('#inv-grid')!.scrollTop, atEnd: (g => g.scrollTop + g.clientHeight >= g.scrollHeight - 1)(document.querySelector('#inv-grid')!), pickedTop: picked ? picked.top - grid.top : null, pickedClear: picked ? Math.min(end, grid.bottom) - picked.bottom : null };
});

// Whole items with nothing chosen, with the bar open on an item of the first row, and pulled up (issue #2934, DESIGN.md).
for (const [width, height, idle, bar, pulled] of [[390, 844, 9, 6, 12], [390, 664, 6, 6, 9], [375, 667, 6, 6, 9], [320, 568, 4, 2, 6], [430, 932, 9, 6, 12], [768, 1024, 10, 5, 15]] as const) {
  test(`upright wardrobe ${width}x${height}: items, spacing and a clear choice @desktop`, async ({ page }) => {
    await open(page, width, height);
    await pickTab(page, 'head-top');
    expect((await measure(page)).whole).toBeGreaterThanOrEqual(idle);
    const row = await page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('#inv-cats')!, chips = [...nav.querySelectorAll('.chip')], tiles = [...document.querySelectorAll('#inv-grid .inv-tile')].map(t => t.getBoundingClientRect());
      const on = nav.querySelector('.on')!.getBoundingClientRect(), box = nav.getBoundingClientRect(), more = nav.scrollWidth > nav.clientWidth + 1;
      const cut = chips.filter(c => { const r = c.getBoundingClientRect(); return r.left < box.left - 1 && r.right > box.left || r.right > box.right + 1 && r.left < box.right; }).length;
      nav.scrollLeft = 0; const start = chips[0]!.getBoundingClientRect(); nav.scrollLeft = 1e5; const last = chips.at(-1)!.getBoundingClientRect();
      return { count: chips.length, more, cut, whole: on.left >= box.left && on.right <= box.right, startGap: start.left - Math.min(...tiles.map(t => t.left)), endGap: last.right - Math.max(...tiles.map(t => t.right)),
        below: tiles[0]!.top - start.bottom, above: start.top - document.querySelector('#cardwrap')!.getBoundingClientRect().top, small: chips.filter(c => { const r = c.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).length };
    });
    expect(row).toMatchObject({ count: 12, small: 0, whole: true, more: width < 600 });
    if (width < 600) expect(row.cut, 'a cut button tells that more follow').toBeGreaterThan(0);
    expect(Math.abs(row.startGap), 'the first button starts in line with the items').toBeLessThanOrEqual(1);
    expect(Math.abs(row.endGap), 'the last button ends in line with the items').toBeLessThanOrEqual(1);
    expect(row.above).toBeCloseTo(39, 0); expect(row.below).toBeCloseTo(12, 0);

    await page.click('#inv-pull');
    await expect(page.locator('#inv-pull')).toHaveAttribute('aria-expanded', 'true');
    expect((await measure(page)).whole).toBeGreaterThanOrEqual(pulled);
    await page.click('#inv-pull');
    await expect(tall(page)).toHaveCount(0);

    await page.locator('#inv-grid .inv-main').first().click();
    if (!await page.locator('#inv-foot').isVisible()) await page.locator('#inv-grid .inv-main').nth(1).click();
    expect((await measure(page)).whole).toBeGreaterThanOrEqual(bar);
    for (const tab of ['head-top', 'color', 'ball', 'sets']) {
      await pickTab(page, tab);
      const items = page.locator(tab === 'sets' ? '#inv-grid .inv-set:not(.own) .inv-main' : '#inv-grid .inv-main');
      for (const index of [1, 5, await items.count() - 1]) {
        await items.nth(index).click();
        if (!await page.locator(chosenPart).count()) continue;   // the worn item without colours opens no bar
        await expect.poll(async () => { const m = await measure(page); return m.pickedClear! >= (m.atEnd ? 0 : 22) && m.pickedTop! >= (m.scroll ? 11 : -1); }, { message: `${tab} ${index} is whole` }).toBe(true);
        expect((await measure(page)).pickedClear, `${tab} ${index} stays clear of the bar`).toBeGreaterThanOrEqual(0);
      }
    }
    for (const button of await page.locator('#inv-pull, #inv-back').all()) {
      const box = (await button.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.5);
    }
    // The filter and the buttons of the bar have the common 40px; touch-hit-areas.spec.ts checks their 44px touch area (#3078).
    // The filter keeps its 40px on the sheet's edge; Cancel and the main button have the footer height (#3262).
    for (const button of await page.locator('#m-inventory .rarity-filter-trigger:visible').all()) expect((await button.boundingBox())!.height).toBeCloseTo(40, 0);
    for (const button of await page.locator('#inv-foot button:not(.inv-sw):visible').all()) expect((await button.boundingBox())!.height).toBeCloseTo(48, 0);
  });
}

test('a choice lowers the pulled-up list; Cancel, Buy and Equip bring it back to its place @desktop', async ({ page }) => {
  await open(page, 390, 844);
  await pickTab(page, 'head-top');
  const choose = async () => {
    if (!await tall(page).count()) await page.click('#inv-pull');
    await page.evaluate(() => { document.querySelector('#inv-grid')!.scrollTop = 150; });
    const before = await measure(page);
    await page.locator('#inv-grid .inv-tile.locked .inv-main[data-part="wizard"]').or(page.locator('#inv-grid .inv-main[data-part="wizard"]')).first().click();
    await expect(tall(page)).toHaveCount(0);
    await expect(page.locator('#inv-foot')).toBeVisible();
    return before;
  };
  const back = async (before: Awaited<ReturnType<typeof measure>>) => {
    await expect(page.locator('#inv-foot')).toBeHidden();
    await expect(tall(page)).toHaveCount(1);
    expect((await measure(page)).scroll).toBeCloseTo(before.scroll, 0);
  };
  let before = await choose();
  await page.click('#inv-no'); await back(before);
  before = await choose();
  await page.click('#inv-buy'); await back(before);
  await expect(page.locator('#inv-cats [data-chip="head-top"] canvas')).toHaveAttribute('data-thumb', /^wizard/);
});

test('an owned item with colours: Cancel and Equip bring the pulled-up list back and focus its tile @desktop', async ({ page }) => {
  await open(page, 390, 844);
  await pickTab(page, 'head-top');
  const part = (await page.locator('#inv-grid .inv-tile:not(.locked)').filter({ has: page.locator('.inv-dots') }).first().locator('.inv-main').getAttribute('data-part'))!;
  const tile = page.locator(`#inv-grid .inv-main[data-part="${part}"]`);
  const chooseColour = async (): Promise<number> => {
    if (!await tall(page).count()) await page.click('#inv-pull');
    const { scroll } = await measure(page);
    await tile.click();
    await expect(tall(page)).toHaveCount(0);
    await page.locator('#inv-vbar .inv-sw:not(.on):not(.dim)').first().click();
    await expect(page.locator('#inv-buy')).toBeEnabled();
    return scroll;
  };
  for (const button of ['#inv-no', '#inv-buy']) {
    const scroll = await chooseColour();
    await page.click(button);
    await expect(page.locator('#inv-foot'), button).toBeHidden();
    await expect(tall(page), button).toHaveCount(1);
    expect((await measure(page)).scroll, button).toBeCloseTo(scroll, 0);
    await expect(tile, button).toBeFocused();
  }
  // Another category closes the bar, too, but the list has no place to go back to there: it stays low.
  await chooseColour();
  await page.click('#inv-cats [data-chip="mouth"]');
  await expect(page.locator('#inv-foot')).toBeHidden();
  await expect(tall(page)).toHaveCount(0);
});

test('a drag inside the open rarity filter leaves the sheet alone and its switches keep their clicks @desktop', async ({ page }) => {
  await open(page, 390, 844);
  await page.click('.rarity-filter-trigger');
  const panel = page.locator('.ov-head .helppanel'), toggle = panel.getByRole('switch').first();
  await expect(panel).toBeVisible();
  const { sheet } = await measure(page), box = (await toggle.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 30); await page.mouse.move(x, y + 60);
  const area = (await panel.boundingBox())!;
  expect(y + 60, 'the drag ends inside the panel').toBeLessThan(area.y + area.height);
  await expect(page.locator('#cardwrap.pulling')).toHaveCount(0);
  expect((await measure(page)).sheet).toBeCloseTo(sheet, 0);
  await page.mouse.up();
  await expect(tall(page)).toHaveCount(0);
  const before = await toggle.getAttribute('aria-checked');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
});

test('a drag of the edge follows the finger and decides on release; Back closes the wardrobe @mobile', async ({ page }) => {
  await open(page, 390, 844, { motion: 'no-preference' });
  const top = async () => (await measure(page)).sheet, low = await top();
  const drag = async (dy: number, release = true) => {
    const edge = (await page.locator('.ov-head').boundingBox())!, x = 110, y = edge.y + 30;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + dy / 2); await page.mouse.move(x, y + dy);
    const during = await top(); if (release) await page.mouse.up(); return during;
  };
  expect(await drag(-100)).toBeCloseTo(low - 100, 0);
  await expect(tall(page)).toHaveCount(1);
  await expect.poll(top).toBeLessThan(low - 120);
  await drag(-20);
  await expect(tall(page), 'a short drag falls back').toHaveCount(1);
  await drag(120);
  await expect(tall(page)).toHaveCount(0);
  await expect.poll(top).toBeCloseTo(low, 0);
  await page.goBack();
  await expect(page.locator('#m-playbig')).toBeVisible();
});

test('the figure opens the category of the part that is tapped; the beach closes nothing @mobile', async ({ page }) => {
  await open(page, 390, 844);
  // The scene moves beside the list after the open: a point that is read before it stands lies next to the figure.
  await page.evaluate(async () => {
    const view = () => { const v = window.__wbDebug!.sceneView(); return `${v.ox} ${v.oy} ${v.s}`; };
    for (let last = view(), still = 0; still < 20; still++) { await new Promise(requestAnimationFrame); const now = view(); if (now !== last) { last = now; still = 0; } }
  });
  const point = (dy: number) => page.evaluate(d => { const v = window.__wbDebug!.sceneView(); return { x: v.ox + 200 * v.s, y: v.oy + (500 + d) * v.s }; }, dy);
  for (const [dy, tab] of [[-100, 'head-top'], [-75, 'eye-line'], [-60, 'mouth'], [-47, 'neck'], [-20, 'body']] as const) {
    const at = await point(dy);
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.locator(`#inv-cats [data-chip="${tab}"]`)).toHaveAttribute('aria-selected', 'true');
  }
  // A drag that starts on the hat is no tap: Body stays chosen.
  const hat = await point(-100);
  await page.mouse.move(hat.x, hat.y); await page.mouse.down(); await page.mouse.move(hat.x + 30, hat.y); await page.mouse.move(hat.x + 60, hat.y); await page.mouse.up();
  await expect(page.locator('#inv-cats [data-chip="body"]')).toHaveAttribute('aria-selected', 'true');
  await page.touchscreen.tap(12, 160);
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.click('#inv-pull');
  await page.touchscreen.tap(12, 60);
  await expect(tall(page), 'a tap on the beach lowers a pulled-up list').toHaveCount(0);
  await expect(page.locator('#m-inventory')).toBeVisible();
});

test('one arrow key press moves the choice and the focus by one @desktop', async ({ page }) => {
  await open(page, 390, 844);
  await pickTab(page, 'color');
  await page.locator('#inv-cats [data-chip="color"]').focus();
  for (const tab of ['hair', 'head-top', 'eyes']) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', tab);
    await expect(page.locator(`#inv-cats [data-chip="${tab}"]`)).toBeFocused();
  }
});

test('rotation keeps the focus on the chosen category @desktop', async ({ page }) => {
  await open(page, 390, 844);
  await pickTab(page, 'neck');
  await page.locator('#inv-cats [data-chip="neck"]').focus();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('#inv-cats[aria-orientation="vertical"] [data-chip="neck"]')).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#inv-cats[aria-orientation="horizontal"] [data-chip="neck"]')).toBeFocused();
});

test('rotation shows the shape of the other side and keeps the category @desktop', async ({ page }) => {
  await open(page, 390, 844);
  await pickTab(page, 'neck');
  await page.click('#inv-pull');
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('#inv-cats[aria-orientation="vertical"] [data-chip="neck"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#inv-pull')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#inv-cats[aria-orientation="horizontal"] [data-chip="neck"]')).toHaveAttribute('aria-selected', 'true');
  await expect(tall(page)).toHaveCount(0);
});

for (const locale of ['es-ES', 'pl-PL', 'de-DE', 'da-DK']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('every category name fits its button @desktop', async ({ page }) => {
      for (const [width, height] of [[320, 568], [768, 1024]] as const) {
        await open(page, width, height);
        const cut = await page.locator('#inv-cats .chip').evaluateAll(chips => chips.filter(c => {
          const range = document.createRange(); range.selectNodeContents(c); const t = range.getBoundingClientRect(), b = c.getBoundingClientRect();
          return t.left < b.left + 2 || t.right > b.right - 2;
        }).map(c => c.textContent));
        expect(cut, `${width}x${height}`).toEqual([]);
        if (width === 768) expect(await page.locator('#inv-cats').evaluate(n => n.scrollWidth <= n.clientWidth + 1), 'all twelve show at once').toBe(true);
      }
    });
  });
}

/**
 * The header row with its search button (#3312): no control lies on another and the arrow takes a tap, whatever the safe areas leave
 * of the window. `sizes`: width, height, insets; the last is the front display of a folding phone as a home-screen app.
 */
const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
const HEADER_SIZES = [
  ...[320, 360, 364, 375, 383, 390, 430].map(width => ({ width, height: 844, insets: NONE })),
  { width: 390, height: 844, insets: { top: 59, right: 59, bottom: 34, left: 47 } },
  { width: 466, height: 678, insets: { top: 0, right: 84, bottom: 34, left: 0 } },
];
test('the header controls of the upright wardrobe lie clear of each other at every free width @desktop', async ({ page, context, browserName }) => {
  // Only Chromium can set safe areas; Safari checks the sizes without them.
  const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null;
  await open(page, 390, 844);
  // The longest word any language has for the filter button, and the most digits of gold.
  await page.evaluate(() => { document.querySelector('.rarity-filter-trigger')!.textContent = 'Seltenheit'; document.querySelector('#inv-gold')!.textContent = '99999'; });
  for (const { width, height, insets } of cdp ? HEADER_SIZES : HEADER_SIZES.filter(s => s.insets === NONE)) {
    await cdp?.send('Emulation.setSafeAreaInsetsOverride', { insets });
    await page.setViewportSize({ width, height });
    const where = `${width}x${height} ${JSON.stringify(insets)}`;
    await expect.poll(() => page.evaluate(() => {
      const controls = ['#m-inventory .gold-chip', '#inv-pull', '#inv-search-open', '#inv-rarity-help .helpbtn', '#inv-back'].map(q => ({ q, el: document.querySelector(q)! }));
      const faults: string[] = [];
      for (const [i, a] of controls.entries()) {
        const r = a.el.getBoundingClientRect();
        if (r.left < 0 || r.right > innerWidth) faults.push(`${a.q} off screen`);
        if (a.q !== '#m-inventory .gold-chip' && !a.el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) faults.push(`${a.q} takes no tap`);
        for (const b of controls.slice(i + 1)) {
          const o = b.el.getBoundingClientRect();
          if (r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom) faults.push(`${a.q} on ${b.q}`);
        }
      }
      return faults;
    }), { message: where }).toEqual([]);
  }
});
