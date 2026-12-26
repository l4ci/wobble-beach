import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { pickTab } from '../visual/wardrobe-tabs';

// The wardrobe sheet (portrait) and side panel (landscape) in the new look (#1122): geometry, no dim, ribbon, X, gold, the 180px grid.
async function open(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await navigateCase(page, 'wardrobe-sheet', { frame: true, query: '&verify=off' });
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
}
// The second chip row (#2608) costs one control row: ctl-h plus its 19px of padding and margin.
const secondRow = (page: Page) => page.locator('.cardwrap').evaluate(el => {
  const probe = document.createElement('div'); probe.style.cssText = 'position:absolute;visibility:hidden;height:calc(var(--ctl-h) + 19px)'; el.append(probe);
  const h = probe.getBoundingClientRect().height; probe.remove(); return h;
});
// The sheet grows by that row only on a phone from 840px of height; elsewhere the grid gives it up (--inv-chip-row is 0px).
const sheetGain = (page: Page) => page.locator('.cardwrap').evaluate(el => getComputedStyle(el).getPropertyValue('--inv-chip-row').trim() !== '0px');
const chipRow = async (page: Page) => (await sheetGain(page)) ? secondRow(page) : 0;
const box = (page: Page, selector: string) => page.locator(selector).first().evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; });

test('portrait: a bottom sheet with sand fill, ribbon and X, gold and Rarity in its title row; the scene is not dimmed', async ({ page }) => {
  await open(page, 390, 844);
  const sheet = await box(page, '.cardwrap');
  expect(sheet.w).toBe(390);
  expect(Math.round(sheet.bottom)).toBe(844);
  expect((sheet.h - 32 - await chipRow(page)) / 844, 'the sheet is 52 % plus the 32px title row of a narrow sheet plus one chip row').toBeCloseTo(0.52, 2);
  expect(await page.locator('#menu').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await page.locator('.cardwrap').evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await expect(page.locator('.cardwrap > .ptitle')).toBeVisible();
  await expect(page.locator('#inv-back.pclose')).toBeVisible();
  // #2607: gold and "Rarity ?" are the sheet's title row, on the line under the ribbon of a narrow sheet.
  const gold = await box(page, '#m-inventory > .ov-head > .gold-chip'), help = await box(page, '#inv-rarity-help'), ribbon = await box(page, '.cardwrap > .ptitle');
  expect(Math.min(gold.y, help.y), 'the title row is on the sheet').toBeGreaterThanOrEqual(sheet.y);
  expect(Math.min(gold.y, help.y), 'the title row is under the ribbon').toBeGreaterThanOrEqual(ribbon.bottom);
  expect(gold.h, 'gold is small').toBeLessThanOrEqual(32);
});

test('landscape: a side panel on the right that leaves room for its ribbon', async ({ page }) => {
  await open(page, 844, 390);
  const panel = await box(page, '.cardwrap');
  expect(Math.round(panel.right)).toBe(844);
  expect(panel.w / 844).toBeCloseTo(0.43, 1);
  const ribbon = await box(page, '.cardwrap > .ptitle');
  expect(ribbon.y, 'the ribbon is not cut off at the top').toBeGreaterThanOrEqual(0);
  expect((await box(page, '#inv-back')).y).toBeGreaterThanOrEqual(0);
  // #2607: the title row is on the panel, not in the area beside it.
  expect((await box(page, '#inv-rarity-help')).x, 'the title row is on the panel').toBeGreaterThanOrEqual(panel.x);
  expect((await box(page, '#m-inventory > .ov-head > .gold-chip')).x, 'gold is on the panel').toBeGreaterThanOrEqual(panel.x);
});

test('the item grid keeps 180px at 390px height; below that the sheet scrolls instead', async ({ page }) => {
  await open(page, 844, 390);
  expect((await box(page, '#inv-grid')).h).toBeGreaterThanOrEqual(180);
  await page.locator('#inv-grid .inv-main[data-part="cap"]').click();   // opens the variant row: the footer grows
  await expect(page.locator('#inv-vbar')).toBeVisible();
  const grid = (await box(page, '#inv-grid')).h;
  expect(grid).toBeGreaterThanOrEqual(180);
  const card = await page.locator('#m-inventory').evaluate(el => ({ scrolls: el.scrollHeight > el.clientHeight, client: el.clientHeight }));
  expect(card.client).toBeGreaterThan(0);
  // The footer stays reachable at the panel's bottom edge, whether the card scrolls or not.
  expect((await box(page, '.inv-foot')).bottom).toBeLessThanOrEqual(390);
});

for (const [width, height] of [[390, 844], [390, 700]] as const) {
  test(`the sheet has one height for every category at ${width}x${height}; the grid is one chip row taller where there is no second row`, async ({ page }) => {
    await open(page, width, height);
    const sheets = new Set<number>(), grids = new Map<string, number>();
    for (const cat of ['head-top', 'color', 'ball', 'hair', 'body']) {
      await pickTab(page, cat);
      sheets.add(Math.round((await box(page, '.cardwrap')).h));
      grids.set(cat, Math.round((await box(page, '#inv-grid')).h));
    }
    expect([...sheets], 'one sheet height').toHaveLength(1);
    expect(new Set(['head-top', 'color', 'hair', 'body'].map(c => grids.get(c))).size, 'Wobble categories share one grid height').toBe(1);
    expect(grids.get('ball')! - grids.get('head-top')!, 'a category without a second row gets its room').toBeCloseTo(await secondRow(page), -1);
  });
}

test('the sheet grows by the second chip row only on a phone from 840px of height (#2608)', async ({ page }) => {
  for (const [width, height, gain] of [[390, 844, true], [393, 852, true], [414, 840, true], [414, 836, false], [390, 700, false], [320, 568, false], [768, 1024, false]] as const) {
    await open(page, width, height);
    expect(await sheetGain(page), `${width}x${height}`).toBe(gain);
  }
});

test('landscape 844x390: a one-row category keeps a full row of items above the footer', async ({ page }) => {
  await open(page, 844, 390);
  await pickTab(page, 'ball');
  expect((await box(page, '#inv-grid')).h).toBeGreaterThanOrEqual(180);
  // The footer shows once an item is picked (caption plus buttons, 82px, see the footer test below): the first row ends above it.
  const rowEnd = await page.evaluate(() => Math.round(document.querySelector('#inv-grid .inv-tile')!.getBoundingClientRect().bottom));
  expect(rowEnd + 82, 'the first row of items fits above the footer').toBeLessThanOrEqual(390);
});

test('freckles use the canonical thumbnail in the wardrobe sheet', async ({ page }, info) => {
  await open(page, 390, 844);
  await pickTab(page, 'eye-line');
  const thumb = page.locator('canvas[data-thumb="freckles"]');
  await expect(thumb).toBeVisible();
  expect(await thumb.evaluate(async element => {
    const canvas = element as HTMLCanvasElement;
    const thumbModule = '/src/render/skins/thumbnail.ts', colorsModule = '/src/data/colors.ts';
    const [{ drawItemThumb }, { PALETTES }] = await Promise.all([import(thumbModule), import(colorsModule)]);
    const expected = document.createElement('canvas'); expected.width = canvas.width; expected.height = canvas.height;
    drawItemThumb(expected.getContext('2d'), expected.width, 'freckles', PALETTES.Orange);
    return canvas.toDataURL() === expected.toDataURL();
  })).toBe(true);
  await thumb.screenshot({ path: info.outputPath('freckles-wardrobe.png') });
});

test('320px wide: nothing overflows sideways and the gold does not meet the ribbon', async ({ page }) => {
  await open(page, 320, 568);
  const card = await page.locator('#m-inventory').evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(card.sw).toBeLessThanOrEqual(card.cw);
  expect(await page.locator('#inv-grid').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const sheet = await box(page, '.cardwrap'), gold = await box(page, '#m-inventory > .ov-head > .gold-chip'), help = await box(page, '#inv-rarity-help');
  expect(Math.min(gold.y, help.y), 'the title row is on the sheet').toBeGreaterThanOrEqual(sheet.y);
  expect(gold.right, 'gold and "Rarity ?" do not meet').toBeLessThan(help.x);
  expect(help.right).toBeLessThanOrEqual(320);
  expect((await box(page, '#inv-grid')).h).toBeGreaterThanOrEqual(180);
  for (const tile of await page.locator('#inv-grid .inv-tile').all()) {
    const b = await tile.evaluate(el => { const r = el.getBoundingClientRect(), g = el.closest('#inv-grid')!.getBoundingClientRect(); return r.left >= g.left - 1 && r.right <= g.right + 1; });
    expect(b).toBe(true);
  }
});

// #1556: the target sizes, each a state of the wardrobe-sizes case with an owned cap colour picked (Equip and Cancel shown).
const SIZES = [
  { state: 'size-386x534', width: 386, height: 534, inset: 0 }, { state: 'size-382x678-inset', width: 382, height: 678, inset: 34 },
  { state: 'size-320x568', width: 320, height: 568, inset: 0 }, { state: 'size-390x844', width: 390, height: 844, inset: 0 },
  { state: 'size-844x390', width: 844, height: 390, inset: 0 },
  { state: 'size-390x844-inset', width: 390, height: 844, inset: 34 }, { state: 'size-844x390-inset', width: 844, height: 390, inset: 21 },
] as const;
for (const size of SIZES) {
  test(`${size.state}: one full row of items (portrait), the strip and both buttons show`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await openVerifiedFrame(page, 'wardrobe-sizes', size.state);
    const facts = await page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const card = r('#m-inventory'), grid = r('#inv-grid'), foot = r('.inv-foot');
      const top = Math.max(card.top, grid.top), bottom = Math.min(card.bottom, grid.bottom, foot.top);
      const rows = new Set([...document.querySelectorAll('#inv-grid .inv-tile')].map(t => t.getBoundingClientRect())
        .filter(t => t.top >= top - 0.5 && t.bottom <= bottom + 0.5).map(t => Math.round(t.top)));
      const shown = (s: string) => { const b = r(s); return b.top >= 0 && b.bottom <= innerHeight && getComputedStyle(document.querySelector(s)!).visibility === 'visible'; };
      const gain = getComputedStyle(document.querySelector('.cardwrap')!).getPropertyValue('--inv-chip-row').trim() !== '0px';
      const scrolls = document.querySelector('#m-inventory')!.scrollHeight > document.querySelector('#m-inventory')!.clientHeight;
      const sheet = r('.cardwrap'), head = r('#m-inventory > .ov-head');
      return { rows: rows.size, scrolls, gain, buy: shown('#inv-buy'), cancel: shown('#inv-no'), strip: shown('#inv-vbar .inv-sw.on'), sheet: sheet.height, sheetTop: sheet.top, sheetLeft: sheet.left, headTop: head.top, headLeft: head.left };
    });
    const portrait = size.height > size.width;
    // #2608: from 840px of height the portrait sheet is one chip row taller, so a full row shows above the footer on a two-row category. Below that
    // (and in the landscape panel) the grid keeps its 180px minimum and the sheet scrolls a little, as it did on main at 320x568.
    if (portrait && facts.gain) expect(facts.rows, 'full rows of items above the footer').toBeGreaterThanOrEqual(1);
    else expect(facts.scrolls, 'a two-row category scrolls the sheet').toBe(true);
    expect([facts.buy, facts.cancel, facts.strip], 'Equip, Cancel and the picked colour are on screen').toEqual([true, true, true]);
    if (portrait) {
      // AC-4 and #2608: 60 % of the room inside the safe area up to 700 px of height, 52 % above, plus one chip row and the room for the home bar (#2933).
      expect((facts.sheet - size.inset - 32 - await chipRow(page)) / (size.height - size.inset)).toBeCloseTo(size.height <= 700 ? 0.6 : 0.52, 2);   // + the 32px title row of a narrow sheet (#2607)
    }
    // #2607: the title row hangs on the sheet.
    expect(facts.headTop, 'the title row is on the sheet').toBeGreaterThanOrEqual(facts.sheetTop - 20);
    expect(facts.headLeft, 'the title row is on the sheet').toBeGreaterThanOrEqual(facts.sheetLeft);
  });
}

// #2933: the sheet reaches the screen edge on a phone with a home bar; the room for the bar is inside it.
for (const { state, width, height, bottom, side } of [
  { state: 'size-390x844-inset', width: 390, height: 844, bottom: 34, side: 0 }, { state: 'size-844x390-inset', width: 844, height: 390, bottom: 21, side: 59 },
  { state: 'size-382x678-inset', width: 382, height: 678, bottom: 34, side: 0 },
]) {
  test(`${state}: the sheet touches the screen edges, its controls and last items clear the device insets`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'wardrobe-sizes', state);
    const edges = () => page.locator('.cardwrap').evaluate(el => {
      const r = el.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
      const inside = (px: number, py: number) => el.contains(document.elementFromPoint(px, py));
      return { bottom: r.bottom, right: r.right, coversBottom: inside(x, innerHeight - 1), coversRight: inside(innerWidth - 1, y) };
    });
    const flush = { bottom: height, right: width, coversBottom: true, coversRight: true };
    expect(await edges(), 'with the footer').toEqual(flush);
    for (const selector of ['#inv-buy', '#inv-no', '#inv-vbar .inv-sw.on']) expect((await box(page, selector)).bottom, `${selector} is above the home bar`).toBeLessThanOrEqual(height - bottom);
    for (const selector of ['#inv-no', '#inv-back', '#inv-rarity-help', '#inv-cats', '#inv-grid']) expect((await box(page, selector)).right, `${selector} clears the right inset`).toBeLessThanOrEqual(width - side);

    await pickTab(page, 'ball');   // a new tab has nothing picked, so no footer
    await expect(page.locator('#inv-foot')).toBeHidden();
    expect(await edges(), 'without the footer').toEqual(flush);
    expect((await box(page, '#m-inventory')).bottom, 'the items scroll above the home bar').toBeLessThanOrEqual(height - bottom);
    const last = await page.locator('#inv-grid').evaluate(grid => {
      for (const el of [grid, document.querySelector('#m-inventory')!]) el.scrollTop = el.scrollHeight;
      const main = [...grid.querySelectorAll('.inv-main')].at(-1)!, r = main.getBoundingClientRect();
      return { bottom: r.bottom, hit: main.contains(document.elementFromPoint((r.left + r.right) / 2, r.bottom - 4)) };
    });
    expect(last.bottom, 'the last item is above the home bar').toBeLessThanOrEqual(height - bottom);
    expect(last.hit, 'the last item takes a tap').toBe(true);
  });
}

// #1683 (replaces the one-height rule of #1556): one footer height across wardrobe category and showcase tabs; since the PR #1745 review the
// caption (name, rarity, price) stands above the buttons for every content type, so the bar has one height with and without colours.
const STRIP_KINDS = ['worn', 'owned', 'lock-price', 'level-lock'] as const;
const footHeight = async (page: Page, selector: string) => Math.round((await box(page, selector)).h);
test('one footer height with and without the colour strip, the same on showcase tabs; the strip scrolls and shows the picked colour', async ({ page }) => {
  await page.setViewportSize({ width: 386, height: 534 });
  const withStrip: number[] = [];
  for (const kind of STRIP_KINDS) {
    await openVerifiedFrame(page, 'wardrobe-foot-line', `${kind}-386x534`);
    withStrip.push(await footHeight(page, '.inv-foot'));
  }
  expect(new Set(withStrip).size, `strip footer heights ${STRIP_KINDS.map((k, i) => `${k} ${withStrip[i]}`).join(', ')}`).toBe(1);
  expect(withStrip[0], 'with the strip: caption plus one row').toBe(82);
  await openVerifiedFrame(page, 'wardrobe-foot-line', 'purchase-386x534');
  const plain = await footHeight(page, '.inv-foot');
  expect(plain, 'without the strip: the same caption above the buttons').toBe(82);
  // The showcase bar of the same content has the wardrobe's height (item-bar case: a part with colours, a part without).
  for (const [state, height] of [['showcase-part-colours-buyable', withStrip[0]], ['showcase-part-plain-buyable', plain]] as const) {
    await openVerifiedFrame(page, 'item-bar', state);
    expect(await footHeight(page, '#inv-foot'), state).toBe(height);
  }
  // A part with colours keeps one full row of items above its caption and its one row (the wardrobe shows no season, #1764).
  await openVerifiedFrame(page, 'wardrobe-foot-line', 'owned-386x534');
  const colours = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const card = r('#m-inventory'), grid = r('#inv-grid'), foot = r('.inv-foot'), tile = r('#inv-grid .inv-tile');
    const gain = getComputedStyle(document.querySelector('.cardwrap')!).getPropertyValue('--inv-chip-row').trim() !== '0px';
    const scrolls = document.querySelector('#m-inventory')!.scrollHeight > document.querySelector('#m-inventory')!.clientHeight;
    return { foot: Math.round(foot.height), gain, scrolls, rowShows: tile.top >= Math.max(card.top, grid.top) - 0.5 && tile.bottom <= foot.top + 0.5,
      oneRow: Math.abs(r('#inv-buy').top + r('#inv-buy').height / 2 - (r('#inv-vbar').top + r('#inv-vbar').height / 2)) < 2,
      // The bar stays a real box (catalog.spec.ts screenshots it, sizeGrid reads its offsetHeight) and holds the price and both buttons.
      barHolds: (() => { const bar = r('#inv-buybar'); return bar.width > 0 && bar.height > 0 && ['#inv-buy-price', '#inv-buy', '#inv-no'].every(s => {
        const e = r(s); return e.left >= bar.left - 0.5 && e.right <= bar.right + 0.5 && e.top >= bar.top - 0.5 && e.bottom <= bar.bottom + 0.5; }); })(),
      // The bar's box lies over the strip; a tap on a swatch still reaches the swatch.
      swatchTaps: (() => { const sw = r('#inv-vbar .inv-sw'); return document.elementFromPoint(sw.left + sw.width / 2, sw.top + sw.height / 2)?.closest('.inv-sw') != null; })() };
  });
  expect(colours.barHolds, '#inv-buybar is a box around the price and both buttons').toBe(true);
  expect(colours.swatchTaps, 'a tap on a swatch reaches it through the bar').toBe(true);
  expect(colours.foot, 'the footer of a part with colours: caption plus one row').toBe(82);
  // #2608: a full row shows above the footer where the sheet has the chip row; on a shorter screen the grid keeps its 180px minimum and the sheet scrolls.
  if (colours.gain) expect(colours.rowShows, 'one full row of items above the footer').toBe(true);
  else expect(colours.scrolls, 'a two-row category scrolls the sheet').toBe(true);
  expect(colours.oneRow, 'the strip and the buttons share one row').toBe(true);
  await openVerifiedFrame(page, 'wardrobe-foot-line', 'level-lock-386x534');
  const strip = await page.locator('#inv-vbar').evaluate(el => {
    const row = el.getBoundingClientRect(), on = el.querySelector('.inv-sw.on')!.getBoundingClientRect();
    return { scrolls: el.scrollWidth > el.clientWidth, fade: el.getAttribute('data-fade') ?? '', inView: on.left >= row.left && on.right <= row.right, overflowX: getComputedStyle(el).overflowX };
  });
  expect(strip.overflowX).toBe('auto');
  expect(strip.scrolls, 'the strip holds more colours than it shows').toBe(true);
  expect(strip.fade, 'an edge fade marks the hidden colours').toMatch(/[lr]/);
  expect(strip.inView, 'the picked colour is in view').toBe(true);
});

// #1682: a part with colours names its item and rarity too, as a colour, a ball and a part without colours do.
for (const kind of ['worn', 'owned', 'lock-price', 'level-lock', 'purchase']) {
  test(`${kind}: the footer shows the item name and its rarity`, async ({ page }) => {
    await page.setViewportSize({ width: 386, height: 534 });
    await openVerifiedFrame(page, 'wardrobe-foot-line', `${kind}-386x534`);
    await expect(page.locator('#inv-buy-name .cosmetic-name > b'), 'the item name').toBeVisible();
    // The gold level item (cap:gold) is never sold, so it has no rarity tier (src/data/rarity.ts) and no badge (#1683).
    if (kind === 'level-lock') await expect(page.locator('#inv-buy-name .rarity-pill'), 'no badge for an unsold level item').toHaveCount(0);
    else await expect(page.locator('#inv-buy-name .rarity-pill'), 'the rarity badge').toBeVisible();
  });
}

test('320x568 in German (long labels): every footer state keeps its content height and unwrapped buttons inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const kind of ['worn', 'owned', 'lock-price', 'level-lock', 'purchase']) {
    await openVerifiedFrame(page, 'wardrobe-foot-line', `${kind}-386x534`, 'noon', { locale: 'de' });
    const f = await page.evaluate(() => ({
      foot: Math.round(document.querySelector('.inv-foot')!.getBoundingClientRect().height),
      buttons: [...document.querySelectorAll<HTMLElement>('#inv-buy, #inv-no')].map(b => {
        const r = b.getBoundingClientRect();
        return { one: r.height <= 36 && b.scrollWidth <= b.clientWidth, inside: r.left >= 0 && r.right <= innerWidth };
      }),
    }));
    expect(f.foot, `${kind}: footer height`).toBe(82);
    expect(f.buttons, `${kind}: buttons in one line and on screen`).toEqual([{ one: true, inside: true }, { one: true, inside: true }]);
  }
});

test('keyboard order: both tab rows, items, colours, then the buttons', async ({ page }) => {
  await page.setViewportSize({ width: 386, height: 534 });
  await openVerifiedFrame(page, 'wardrobe-foot-line', 'owned-386x534');
  const order = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#m-inventory :is(#inv-cats, #inv-subcats, #inv-grid, #inv-vbar, #inv-buybar) button')]
    .filter(b => b.tabIndex >= 0 && b.getClientRects().length && getComputedStyle(b).visibility === 'visible')
    .map(b => b.closest('#inv-cats, #inv-subcats, #inv-grid, #inv-vbar, #inv-buybar')!.id));
  // #2608: the second row, when it shows, sits between level 1 and the grid.
  const seen = [...new Set(order)];
  expect(seen.filter(id => id !== 'inv-subcats')).toEqual(['inv-cats', 'inv-grid', 'inv-vbar', 'inv-buybar']);
  if (seen.includes('inv-subcats')) expect(seen.indexOf('inv-subcats')).toBe(1);
});

// AC-6: a real touch swipe through the browser's gesture handling (Chromium's touch input), so pan-y and pointercancel apply.
test.describe('category swipe', () => {
  test('a sideways swipe on the grid changes the category; scrolls, strip swipes, mouse drags and the ends do not', async ({ page }) => {
    await open(page, 386, 534);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const swipe = async (x0: number, y0: number, dx: number, dy: number) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dx * i / 8, y: y0 + dy * i / 8 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(50);
    };
    // The swipe walks the tabs in visual order: level 1, with Wobble replaced by its second row (#2608). The selected tab is the lowest row's.
    const current = () => page.locator('#inv-subcats:not([hidden]) [aria-selected="true"], #inv-cats [aria-selected="true"]').last().getAttribute('data-chip');
    const level1 = await page.locator('#inv-cats [data-chip]').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.chip!));
    expect(level1, 'this case runs no season').not.toContain('seasons');
    await pickTab(page, 'wobble');
    const second = await page.locator('#inv-subcats [data-chip]').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.chip!));
    const chips = level1.flatMap(id => id === 'wobble' ? second : [id]);
    await pickTab(page, chips[1]!);
    const grid = await box(page, '#inv-grid'), x = grid.x + grid.w / 2, y = grid.y + Math.min(60, grid.h / 2);
    await swipe(x + 60, y, -120, 10);
    expect(await current(), 'left swipe: next category').toBe(chips[2]);
    await swipe(x - 60, y, 120, -10);
    expect(await current(), 'right swipe: previous category').toBe(chips[1]);
    await swipe(x, y + 40, 10, -100);
    expect(await current(), 'a vertical scroll keeps the category').toBe(chips[1]);
    await swipe(x + 60, y, -100, 60);
    expect(await current(), 'a diagonal under 2:1 keeps the category').toBe(chips[1]);
    await page.mouse.move(x + 60, y); await page.mouse.down(); await page.mouse.move(x - 60, y, { steps: 8 }); await page.mouse.up();
    expect(await current(), 'a mouse drag keeps the category').toBe(chips[1]);
    await pickTab(page, 'head-top');
    await page.locator('#inv-grid .inv-main[data-part="cap"]').click();
    const strip = await box(page, '#inv-vbar');
    await swipe(strip.x + strip.w - 10, strip.y + strip.h / 2, -Math.min(120, strip.w - 20), 0);
    expect(await current(), 'a swipe on the colour strip keeps the category').toBe('head-top');
    await pickTab(page, chips[0]!);
    await swipe(x - 60, y, 120, 0);
    expect(await current(), 'no wrap before the first category').toBe(chips[0]);
    await pickTab(page, chips.at(-1)!);
    await swipe(x + 60, y, -120, 0);
    expect(await current(), 'no wrap after the last category').toBe(chips.at(-1));
  });
});

// Review of #1647: the header above the figure is part of the wardrobe; an outside tap on the beach still closes it.
for (const [width, height, beach] of [[390, 844, [40, 300]], [1280, 800, [300, 400]]] as const) {
  test(`${width}x${height}: a tap on the gold or "Rarity ?" keeps the wardrobe open; a tap on the beach closes it`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await navigateCase(page, 'wardrobe-dismiss', { frame: true, query: '&verify=off' });
    await expect(page.locator('#m-inventory')).toBeVisible();
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    const gold = await box(page, '#m-inventory > .ov-head > .gold-chip');
    await page.mouse.click(gold.x + gold.w / 2, gold.y + gold.h / 2);
    await page.waitForTimeout(100);
    await expect(page.locator('#m-inventory'), 'a tap on the gold keeps the wardrobe').toBeVisible();
    await page.locator('#inv-rarity-help .helpbtn').click();
    await expect(page.locator('#inv-rarity-help .helppanel')).toBeVisible();
    await expect(page.locator('#m-inventory'), '"Rarity ?" keeps the wardrobe').toBeVisible();
    await page.locator('#inv-rarity-help .helpbtn').click();
    await page.mouse.click(beach[0], beach[1]);
    await expect(page.locator('#m-inventory'), 'a tap on the beach closes the wardrobe').toBeHidden();
  });
}

test('after a touch swipe the next keyboard activation of a tile is not swallowed', async ({ page }) => {
  await open(page, 386, 534);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await pickTab(page, 'hair');
  const grid = await box(page, '#inv-grid'), x = grid.x + grid.w / 2, y = grid.y + 60;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + 60, y }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 60 - 15 * i, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#inv-subcats [data-chip="head-top"][aria-selected="true"]')).toBeVisible();
  await page.waitForTimeout(600);
  const cap = page.locator('#inv-grid .inv-main[data-part="cap"]');
  await cap.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#inv-vbar'), 'Enter on the cap opens its colours').toBeVisible();
});
