// The wardrobe on a screen wider than high (#2934): one category column in the panel, equal gutters, and a choice that is never covered.
import { expect, test, type Page } from '../support/test';
import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { PRESETS, unlockedWardrobe } from './presets';
import { editProfiles } from './seed-save';
import { pickTab } from './wardrobe-tabs';

const RICH = editProfiles(unlockedWardrobe(PRESETS.playerInventory), p => ({ ...p, stats: { ...(p.stats as object), gold: 99999, goldEarned: 99999 } }));

async function open(page: Page, width: number, height: number, clock = '2026-12-01T12:00:00Z'): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedPage(page, { preset: RICH, clock: new Date(clock) });
  await page.goto('/dist/index.html?wbdebug=1');
  await settleHome(page);
  await page.click('#m-inv1');
  await expect(page.locator('#inv-grid .inv-tile').first()).toBeVisible();
}
const chosen = (page: Page) => page.locator('#inv-cats [aria-selected="true"]');
const button = (page: Page, tab: string) => page.locator(`#inv-cats [data-chip="${tab}"]`);
const measure = (page: Page) => page.evaluate(() => {
  const el = (q: string) => document.querySelector<HTMLElement>(q)!, box = (q: string) => el(q).getBoundingClientRect();
  const card = box('#cardwrap'), zoom = card.width / el('#cardwrap').offsetWidth;
  // The inside of the outline as it is laid out: under a zoom the engines round a border and name its width differently.
  const probe = el('#cardwrap').appendChild(document.createElement('i')); probe.style.cssText = 'position:absolute;inset:0;margin:0';
  const inside = probe.getBoundingClientRect(); probe.remove();
  const nav = el('#inv-cats'), strip = nav.getBoundingClientRect(), chips = [...nav.querySelectorAll('.chip')].map(c => c.getBoundingClientRect());
  const grid = box('#inv-grid'), foot = box('#inv-foot'), end = Math.min(grid.bottom, foot.height ? foot.top : innerHeight);
  const tiles = [...document.querySelectorAll('#inv-grid .inv-tile')].map(t => t.getBoundingClientRect()), picked = el('#inv-grid .inv-tile.picked')?.getBoundingClientRect();
  const inner = (q: string) => { const b = document.querySelector(q)?.getBoundingClientRect(); if (!b) return false; return b.left >= card.left && b.right <= innerWidth + 1 && b.top >= 0 && b.bottom <= innerHeight + 1; };
  return {
    zoom, whole: tiles.filter(t => t.top >= grid.top - 1 && t.bottom <= end + 1).length, count: chips.length, wide: Math.min(...chips.map(c => c.width)), high: Math.min(...chips.map(c => c.height)),
    gutters: [chips[0]!.left - inside.left, Math.min(...tiles.map(t => t.left)) - chips[0]!.right, inside.right - Math.max(...tiles.map(t => t.right))],
    more: nav.scrollHeight > nav.clientHeight + 1, cut: chips.filter(c => c.top < strip.bottom - 8 && c.bottom > strip.bottom + 8 || c.top < strip.top - 8 && c.bottom > strip.top + 8).length,
    chosenWhole: (r => r.top >= strip.top - 1 && r.bottom <= strip.bottom + 1)(nav.querySelector('.on')!.getBoundingClientRect()), sheetScrolls: el('#m-inventory').scrollHeight > el('#m-inventory').clientHeight + 1,
    pickedTop: picked ? picked.top - grid.top : null, pickedClear: picked ? end - picked.bottom : null, scroll: el('#inv-grid').scrollTop, stripTop: strip.top, stripEnd: strip.bottom,
    onScreen: ['#inv-back', '.ov-head .gold-chip', '.rarity-filter-trigger', ...el('#inv-foot').classList.contains('idle') ? [] : ['#inv-buy', '#inv-no']].filter(q => !inner(q)),
  };
});

// Whole items with nothing chosen and with the bar open (DESIGN.md of #2934). `all`: the twelve buttons fit without a scroll.
for (const [width, height, idle, bar, all] of [[1280, 800, 8, 8, true], [1920, 1080, 10, 10, true], [1024, 768, 6, 6, true], [1180, 820, 6, 6, true],
  [844, 390, 6, 3, false], [932, 430, 6, 3, false], [667, 375, 4, 2, false], [568, 320, 2, 2, false]] as const) {
  test(`side wardrobe ${width}x${height}: items, equal gutters and a clear choice @desktop`, async ({ page }) => {
    await open(page, width, height);
    await pickTab(page, 'head-top');
    const free = await measure(page);
    expect(free).toMatchObject({ count: 12, more: !all, chosenWhole: true, sheetScrolls: false, onScreen: [] });
    expect(free.whole).toBeGreaterThanOrEqual(idle);
    for (const gutter of free.gutters) expect(gutter / free.zoom, 'one gutter left of the column, between, and right of the items').toBeCloseTo(16, 0);
    expect(Math.min(free.wide, free.high)).toBeGreaterThanOrEqual(43.5);
    if (!all) for (const tab of ['featured', 'color', 'body']) {
      await pickTab(page, tab);
      expect(await measure(page), `${tab}: a cut button tells that more follow`).toMatchObject({ chosenWhole: true });
      expect((await measure(page)).cut, tab).toBeGreaterThan(0);
    }
    for (const tab of ['head-top', 'color', 'ball', 'sets']) {
      await pickTab(page, tab);
      const items = page.locator(tab === 'sets' ? '#inv-grid .inv-set:not(.own) .inv-main' : '#inv-grid .inv-main');
      for (const index of [3, await items.count() - 1]) {
        await items.nth(index).click();
        if (!await page.locator('#inv-grid .inv-tile.picked').count()) continue;   // a part without colours has no mark of its own
        await expect.poll(async () => { const m = await measure(page); return m.pickedTop! >= -1 && m.pickedClear! >= -1; }, { message: `${tab} ${index} is whole` }).toBe(true);
        const m = await measure(page);
        expect(m.onScreen, `${tab} ${index}: the bar is on screen`).toEqual(tab === 'sets' ? ['#inv-no'] : []);   // a set is bought or worn at once: no trial, no Cancel
        expect([m.stripTop, m.stripEnd], 'the bar does not move the column').toEqual([free.stripTop, free.stripEnd]);
      }
    }
    await pickTab(page, 'head-top');
    await page.locator('#inv-grid .inv-main').nth(3).click();
    await expect(page.locator('#inv-foot')).not.toHaveClass(/\bidle\b/);
    expect((await measure(page)).whole).toBeGreaterThanOrEqual(bar);
  });
}

test('a notch on both sides and a home bar: equal gutters, and column and bar stay clear @desktop', async ({ page }) => {
  await open(page, 844, 390);
  await pickTab(page, 'head-top');
  const plain = await measure(page), [side, low] = [59, 21];
  // A browser cannot fake env(safe-area-inset-*); the game reads the insets from these tokens alone.
  await page.evaluate(([x, y]) => { const s = document.documentElement.style; s.setProperty('--safe-raw-left', `${x}px`); s.setProperty('--safe-raw-right', `${x}px`); s.setProperty('--safe-raw-bottom', `${y}px`); }, [side, low] as const);
  await page.locator('#inv-grid .inv-main').nth(3).click();
  await expect(page.locator('#inv-foot')).not.toHaveClass(/\bidle\b/);
  await expect.poll(async () => (await measure(page)).stripEnd, { message: 'the column ends above the home bar' }).toBeLessThanOrEqual(390 - low);
  const m = await measure(page), edge = (q: string) => page.locator(q).evaluate(el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom }; });
  const [left, between, right] = m.gutters as [number, number, number];
  for (const gutter of [left, between, right - side]) expect(gutter / m.zoom, 'the same gutter as without a notch').toBeCloseTo(plain.gutters[0]! / plain.zoom, 0);
  expect(m).toMatchObject({ chosenWhole: true, onScreen: [], sheetScrolls: false });
  expect(m.cut, 'the column still shows that it goes on').toBeGreaterThan(0);
  expect(m.whole, 'the notch costs no column').toBeGreaterThanOrEqual(3);
  expect(await page.locator('#inv-vbar').evaluate(el => el.clientWidth), 'a colour circle shows beside the buttons').toBeGreaterThanOrEqual(28);
  for (const q of ['#inv-back', '#inv-buy', '#inv-no', '#inv-grid .inv-tile.picked']) {
    const b = await edge(q);
    expect(b.right, `${q} is clear of the notch`).toBeLessThanOrEqual(844 - side);
    expect(b.bottom, `${q} is above the home bar`).toBeLessThanOrEqual(390 - low);
  }
  expect((await edge('#inv-cats')).right, 'the column stays left of the items').toBeLessThanOrEqual((await edge('#inv-grid')).left + 1);
});

// Every width and height that changes the form, on both sides. Upright (a square counts): the row and the arrow. Wider than high: the column.
for (const [width, height] of [[799, 800], [800, 800], [801, 800], [599, 600], [600, 600], [601, 600], [640, 360], [641, 360], [999, 600], [1000, 600], [1000, 599], [1279, 700], [1280, 700], [600, 599], [480, 320], [568, 260]] as const) {
  test(`${width}x${height} shows one form with every category @desktop`, async ({ page }) => {
    await open(page, width, height);
    const upright = height >= width;
    await expect(page.locator('#inv-cats')).toHaveAttribute('aria-orientation', upright ? 'horizontal' : 'vertical');
    await expect(page.locator('#inv-pull')).toBeVisible({ visible: upright });
    await expect(page.locator('#inv-cats .chip')).toHaveCount(12);
    await expect(page.locator('#inv-subcats')).toBeHidden();
    const at = await page.evaluate(() => {
      const box = (q: string) => document.querySelector(q)!.getBoundingClientRect(), v = window.__wbDebug!.sceneView();
      const [a, b] = [...document.querySelectorAll('#inv-cats .chip')].map(c => c.getBoundingClientRect()), card = box('#cardwrap');
      return { column: Math.abs(a!.left - b!.left) < 1, row: Math.abs(a!.top - b!.top) < 1, clear: box('#inv-grid').left >= a!.right || box('#inv-grid').top >= a!.bottom, card: { left: card.left, top: card.top }, figure: { x: v.ox + 200 * v.s, y: v.oy + 440 * v.s } };
    });
    expect(at).toMatchObject({ column: !upright, row: upright, clear: true });
    if (upright) expect(at.figure.y, 'the figure stands above the sheet').toBeLessThan(at.card.top); else expect(at.figure.x, 'the figure stands beside the panel').toBeLessThan(at.card.left);
    if (!upright) expect((await measure(page)).onScreen).toEqual([]);
  });
}

test('a window that changes its width keeps the place in the list, however often @desktop', async ({ page }) => {
  await open(page, 1280, 800);
  await pickTab(page, 'head-top');
  const look = () => page.evaluate(() => { const g = document.querySelector<HTMLElement>('#inv-grid')!; return { top: g.scrollTop, columns: getComputedStyle(g).gridTemplateColumns.split(' ').length }; });
  const to = async (width: number) => { await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(250); return look(); };   // the new size, its scroll event and what follows from it
  await page.evaluate(() => { document.querySelector('#inv-grid')!.scrollTop = 660; });
  await page.waitForTimeout(100);
  const start = await look();
  for (const width of [1279, 1278, 1279, 1280]) expect(Math.abs((await to(width)).top - start.top), `a small step to ${width} moves nothing`).toBeLessThan(6);
  const seen: { wide: number; back: number }[] = [];
  for (let round = 0; round < 4; round++) {
    const wide = await to(1920), back = await to(1280);
    expect(wide.columns, 'the width changes the columns').not.toBe(start.columns);
    expect(back.columns).toBe(start.columns);
    seen.push({ wide: Math.round(wide.top), back: Math.round(back.top) });
  }
  expect(seen, 'every round ends where the first one did').toEqual(seen.map(() => seen[0]));
});

test('turning a phone keeps the category, the choice, the trial and the place in the list @desktop', async ({ page }) => {
  await open(page, 390, 844);
  await pickTab(page, 'head-top');
  const first = () => page.evaluate(() => { const top = document.querySelector('#inv-grid')!.getBoundingClientRect().top; return [...document.querySelectorAll<HTMLElement>('#inv-grid [data-part]')].find(t => { const r = t.getBoundingClientRect(); return (r.top + r.bottom) / 2 > top; })!.dataset.part!; });
  const inView = (part: string) => page.evaluate(p => { const g = document.querySelector('#inv-grid')!.getBoundingClientRect(), r = document.querySelector(`#inv-grid [data-part="${p}"]`)!.getBoundingClientRect(); return r.top >= g.top - 2 && r.bottom <= g.bottom + 2; }, part);
  await page.evaluate(() => { document.querySelector('#inv-grid')!.scrollTop = 600; });
  await page.waitForTimeout(50);   // the scroll event
  const part = await first();
  await button(page, 'head-top').focus();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(chosen(page)).toHaveAttribute('data-chip', 'head-top');
  await expect(button(page, 'head-top')).toBeFocused();
  await expect.poll(() => inView(part), { message: `${part} is still in view` }).toBe(true);

  // A colour on trial: the figure keeps it through both turns, and Equip wears it.
  await pickTab(page, 'color');
  const tile = page.locator('#inv-grid .inv-tile:not(.locked):not(.on) .inv-main[data-part]:not([data-part="random"])').last(), colour = (await tile.getAttribute('data-part'))!;
  await tile.click();
  for (const [width, height] of [[390, 844], [844, 390], [390, 844], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await expect(chosen(page)).toHaveAttribute('data-chip', 'color');
    await expect(page.locator('#inv-buy')).toBeEnabled();
    await expect.poll(() => inView(colour)).toBe(true);
    expect((await measure(page)).chosenWhole).toBe(true);
  }
  await page.click('#inv-buy');
  await expect(page.locator(`#inv-grid .inv-tile.on [data-part="${colour}"]`)).toBeVisible();
  await page.reload();   // the address still names the wardrobe
  await expect(page.locator('#inv-grid .inv-tile').first()).toBeVisible();
  await pickTab(page, 'color');
  await expect(page.locator(`#inv-grid .inv-tile.on [data-part="${colour}"]`), 'the equipped colour stays after a reload').toBeVisible();
});

test('Cancel and Equip bring the list back to its place @desktop', async ({ page }) => {
  await open(page, 844, 390);
  await pickTab(page, 'head-top');
  for (const end of ['#inv-no', '#inv-buy']) {
    // A locked item without colours, low in the list, clear of its edge (24px) and behind the bar that opens: a bought one with colours keeps its bar.
    const hit = await page.evaluate(() => {
      const grid = document.querySelector('#inv-grid')!, tile = [...grid.querySelectorAll<HTMLElement>('.locked')].filter(t => !t.querySelector('.inv-dots')).at(-3)!;
      grid.scrollTop += tile.getBoundingClientRect().bottom - grid.getBoundingClientRect().bottom + 30;
      return tile.querySelector<HTMLElement>('[data-part]')!.dataset.part!;
    });
    const { scroll } = await measure(page);
    const at = (await page.locator(`#inv-grid [data-part="${hit}"]`).boundingBox())!;
    await page.mouse.click(at.x + at.width / 2, at.y + 20);   // a locator click would scroll the half-hidden tile first
    await expect(page.locator('#inv-foot')).not.toHaveClass(/\bidle\b/);
    await page.click(end);
    await expect(page.locator('#inv-foot')).toHaveClass(/\bidle\b/);
    expect((await measure(page)).scroll, end).toBeCloseTo(scroll, 0);
  }
});

test('keys: one press is one category; right goes to the items, left comes back to the chosen button @desktop', async ({ page }) => {
  await open(page, 844, 390);
  await pickTab(page, 'color');
  await button(page, 'color').focus();
  for (const [key, tab] of [['ArrowDown', 'hair'], ['ArrowDown', 'head-top'], ['ArrowUp', 'hair'], ['End', 'body'], ['ArrowDown', 'body'], ['Home', 'featured'], ['ArrowDown', 'seasons']] as const) {
    await page.keyboard.press(key);
    await expect(chosen(page), key).toHaveAttribute('data-chip', tab);
    await expect(button(page, tab), key).toBeFocused();
    expect((await measure(page)).chosenWhole, tab).toBe(true);
  }
  await pickTab(page, 'eyes'); await button(page, 'eyes').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#inv-grid :focus')).toHaveCount(1);
  await expect(chosen(page), 'right changes no category').toHaveAttribute('data-chip', 'eyes');
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('#inv-grid :focus'), 'down stays with the items at the end of the list').toHaveCount(1);
  for (let i = 0; i < 4 && !await page.locator('#inv-cats :focus').count(); i++) await page.keyboard.press('ArrowLeft');
  await expect(button(page, 'eyes')).toBeFocused();
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowUp');
  await expect(page.locator('.ov-head :focus, #inv-back:focus, .rarity-filter-trigger:focus'), 'up from the first button reaches the controls on the edge').toHaveCount(1);
  await expect(chosen(page)).toHaveAttribute('data-chip', 'featured');
});

test('two running seasons: one button, and their own row above the items @desktop', async ({ page }) => {
  await open(page, 844, 390, '2026-12-20T12:00:00Z');
  await button(page, 'seasons').click();
  const row = page.locator('#inv-subcats .chip');
  await expect(row).toHaveCount(2);
  await row.last().click();
  const season = await row.last().getAttribute('data-chip');
  await expect(chosen(page)).toHaveAttribute('data-chip', 'seasons');
  await pickTab(page, 'ball'); await expect(page.locator('#inv-subcats')).toBeHidden();
  await button(page, 'seasons').click();
  await expect(page.locator('#inv-subcats [aria-selected="true"]'), 'the season shown last').toHaveAttribute('data-chip', season!);
  const m = await measure(page);
  expect(m.gutters[1]! / m.zoom).toBeCloseTo(16, 0);
});

test('the rarity filter and Back work beside the column @desktop', async ({ page }) => {
  await open(page, 844, 390);
  await pickTab(page, 'head-top');
  const all = await page.locator('#inv-grid .inv-tile').count();
  await page.click('.rarity-filter-trigger');
  const panel = page.locator('#inv-foot .helppanel');
  const box = (await panel.boundingBox())!;
  expect(box.x >= 0 && box.x + box.width <= 844 && box.y >= 0, 'the filter is on screen').toBe(true);
  await panel.getByRole('switch', { checked: true }).first().click();
  await expect.poll(() => page.locator('#inv-grid .inv-tile').count()).toBeLessThan(all);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.goBack();
  await expect(page.locator('#m-playbig')).toBeVisible();
});

for (const locale of ['de-DE', 'en-US', 'es-ES', 'it-IT', 'pl-PL', 'fr-FR', 'tr-TR', 'da-DK']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('names, title and item bar fit @desktop', async ({ page }) => {
      for (const [width, height] of [[568, 320], [667, 375], [1000, 600], [1024, 768], [1280, 800]] as const) {
        await open(page, width, height);
        const cut = await page.locator('#inv-cats .chip').evaluateAll(chips => chips.filter(c => {
          const range = document.createRange(); range.selectNodeContents(c); const t = range.getBoundingClientRect(), b = c.getBoundingClientRect();
          return t.left < b.left + 2 || t.right > b.right - 2;
        }).map(c => c.textContent));
        expect(cut, `${width}x${height}`).toEqual([]);
        await pickTab(page, 'head-top');
        await page.locator('#inv-grid .locked .inv-main').first().click();
        const head = await page.evaluate(() => {
          const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(), ribbon = r('.cardwrap > .ptitle'), /* its folds stand 16px past the box */ filter = r('.rarity-filter-trigger'), buy = r('#inv-buy'), /* the filter stands in the button row, or on a low window on the top line (#3262) */ low = filter.bottom <= buy.top,
            order = [r('.ov-head .gold-chip'), ...ribbon.width ? [ribbon] : [], ...low ? [filter] : [], r('#inv-back')], bar = [...low ? [] : [filter], r('#inv-vbar'), r('#inv-no'), buy].filter(b => b.width);
          return { head: order.slice(1).map((b, i) => Math.round(b.left - order[i]!.right - (ribbon.width && i < 2 ? 16 * ribbon.height / 44 : 0))), bar: bar.slice(1).map((b, i) => Math.round(b.left - bar[i]!.right)), end: r('#cardwrap').right - buy.right };
        });
        for (const gap of [...head.head, ...head.bar]) expect(gap, `${width}x${height} ${JSON.stringify(head)}`).toBeGreaterThanOrEqual(0);
        expect(head.end).toBeGreaterThan(0);
      }
    });
  });
}
