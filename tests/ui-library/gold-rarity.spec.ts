import { openCase as navigateCase } from './open-case';
import { expect, test, type FrameLocator, type Page } from '../support/test';

// One gold display and the rarity legend in the overlay header (#1238).
async function open(page: Page, id: string, viewport = '1280x800', locale = ''): Promise<FrameLocator> {
  return navigateCase(page, id, { query: `&verify=off&viewport=${viewport}${locale ? `&locale=${locale}` : ''}` });
}

const OVERLAYS = [
  // The header is the title row on the sheet's edge (#2607): beside the ribbon, which a side panel under 1000px does not have (#2934).
  { id: 'wardrobe-owned', card: '#m-inventory', grid: '#inv-grid', tile: '.inv-tile', free: false },
] as const;

test('main menu and wardrobe draw the gold amount with the same coin icon', async ({ page }) => {
  const icons: string[] = [];
  let frame = await open(page, 'home-again-none');
  icons.push(await frame.locator('#m-gold .gold-icon').evaluate(el => el.outerHTML));
  for (const o of OVERLAYS) {
    frame = await open(page, o.id);
    const chip = frame.locator(`${o.card} > .ov-head > .gold-chip`);
    await expect(chip).toBeVisible();
    await expect(chip).toContainText('500');
    icons.push(await chip.locator('.gold-icon').evaluate(el => el.outerHTML));
  }
  expect(new Set(icons).size, 'one coin icon').toBe(1);
});

for (const o of OVERLAYS) {
  test(`${o.id}: gold sits at the header's left, "Rarity" at its right, clear of ribbon and close X`, async ({ page }) => {
    for (const viewport of ['1280x800', '900x600', '844x390', '500x900', '390x844', '320x568']) {
      const frame = await open(page, o.id, viewport);
      const f = await frame.locator(o.card).evaluate((card, free) => {
        const r = (el: Element | null) => { const b = el!.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
        const sheet = r(card.closest('.cardwrap'));
        const area = free ? { l: 0, r: innerHeight > innerWidth ? innerWidth : sheet.l, t: 0, b: innerHeight > innerWidth ? sheet.t : innerHeight } : sheet;
        return { card: area, gold: r(card.querySelector(':scope > .ov-head > .gold-chip')), help: r(card.querySelector(':scope > .ov-head > .rarity-help .helpbtn')),
          ribbon: r(document.querySelector('.cardwrap > .ptitle h1')), close: r(card.querySelector(':scope > .pclose')) };
      }, o.free);
      if (o.free) expect(f.help.r <= f.card.r && f.gold.b <= f.card.b, `${viewport}: the header stays in the free area`).toBe(true);
      type Box = typeof f.gold;
      const apart = (a: Box, b: Box) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
      const w = f.card.r - f.card.l;
      expect(f.gold.l - f.card.l, `${viewport}: gold at the left`).toBeLessThan(w / 4);
      expect(f.card.r - f.help.r, `${viewport}: rarity help at the right`).toBeLessThan(w / 4);
      expect(Math.abs(f.gold.t + f.gold.b - f.help.t - f.help.b) / 2, `${viewport}: one header row`).toBeLessThan(4);
      expect(f.help.l - f.gold.r, `${viewport}: not next to each other`).toBeGreaterThan(40);
      for (const [name, box] of [['gold', f.gold], ['help', f.help]] as const) {
        expect(apart(box, f.ribbon), `${viewport}: ${name} clear of the title ribbon`).toBe(true);
        expect(apart(box, f.close), `${viewport}: ${name} clear of the close X`).toBe(true);
      }
    }
    const frame = await open(page, o.id);
    await expect(frame.locator(`${o.card} .rarity-help .helpbtn`)).toHaveText('Seltenheit');
    await expect(frame.locator(`${o.card} .rarity-help .helpbtn`)).toHaveAccessibleName('Seltenheit');
  });

  test(`${o.id}: cards carry no rarity badge, screen readers still hear the tier, the footer keeps the badge (#1353)`, async ({ page }) => {
    const frame = await open(page, o.id);
    const tier = { pebble: 'Kiesel', shell: 'Muschel', starfish: 'Seestern', pearl: 'Perle' } as const;
    // A part with colours opens the wardrobe's variant bar, whose footer leaves out the name; pick one without.
    const card = frame.locator(`${o.grid} ${o.tile}[data-rarity]:not(.on):not(:has(.inv-dots))`).first();
    await expect(card, 'the coloured border stays').toBeVisible();
    await expect(frame.locator(`${o.grid} .rarity-pill`), 'no badge on any card').toHaveCount(0);
    const rarity = (await card.getAttribute('data-rarity')) as keyof typeof tier;
    const button = card.locator('.inv-main');
    await expect(button).toHaveAccessibleName(new RegExp(`, ${tier[rarity]}\\b`));
    await button.click();
    const footBadge = frame.locator(`${o.card} :is(#inv-foot, .inv-foot) .rarity-pill`);
    await expect(footBadge, 'the footer name keeps its badge').toBeVisible();
    await expect(footBadge).toHaveAccessibleName(tier[rarity]);
    await frame.locator(`${o.card} .rarity-help .helpbtn`).click();
    await expect(frame.locator(`${o.card} .rarity-help .helppanel`), 'the legend still opens from the header').toBeVisible();
  });

  test(`${o.id}: the legend lists the four tiers without prices or note`, async ({ page }) => {
    const frame = await open(page, o.id);
    await frame.locator(`${o.card} .rarity-help .helpbtn`).click();
    const tip = frame.locator(`${o.card} .rarity-help .helppanel`);
    await expect(tip.locator('.rarity-help-row [id^="rarity-filter-name-"]')).toHaveText(['Kiesel', 'Muschel', 'Seestern', 'Perle']);
    await expect(tip).not.toContainText('Gold');
    await expect(tip.locator('.rarity-help-note')).toHaveCount(0);
  });

  test(`${o.id}: three columns at 500px so names fit`, async ({ page }) => {
    for (const [viewport, columns] of [['500x900', 3]] as const) {
      const frame = await open(page, o.id, viewport);
      const n = await frame.locator(o.grid).evaluate((grid, tile) => {
        const tops = [...grid.querySelectorAll(tile)].map(t => Math.round(t.getBoundingClientRect().top));
        return tops.filter(t => t === tops[0]).length;
      }, o.tile);
      expect(n, viewport).toBe(columns);
    }
  });
}

// #2607: the title row, measured at the seven target sizes in every language, with few and many gold digits and the filter open. One test per run.
const TITLE_ROW_SIZES = ['320x568', '375x667', '390x844', '568x320', '667x375', '844x390', '1280x800'];
const TITLE_ROW_RUNS = [
  ...['en', 'de', 'fr', 'es', 'it', 'pl', 'da', 'tr'].map(locale => ({ id: 'wardrobe-title-row-many', locale })),
  ...['en', 'da'].map(locale => ({ id: 'wardrobe-title-row-few', locale })),
];
for (const { id, locale } of TITLE_ROW_RUNS) test(`wardrobe title row: nothing overlaps, the title stays centred and the open filter stays on screen (${id}, ${locale})`, async ({ page }) => {
  for (const viewport of TITLE_ROW_SIZES) {
    const frame = await open(page, id, viewport, locale);
    const measure = () => frame.locator('body').evaluate(() => {
      const r = (el: Element | null) => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
      // Upright (#2934) the arrow stands in the place of the title; a side panel under 1000px has none.
      const title = document.querySelector<HTMLElement>(innerHeight > innerWidth ? '#inv-pull' : '#m-title')!;
      // The folds of the ribbon stand 16px past its box; the arrow has none.
      const fold = title.id === 'm-title' ? 16 * title.getBoundingClientRect().height / 44 : 0;
      return { fold, search: r(document.querySelector('#inv-search-open')), title: title.getClientRects().length ? r(title) : null, clipped: title.scrollWidth > title.clientWidth, card: r(document.querySelector('#cardwrap')), gold: r(document.querySelector('#m-inventory > .ov-head > .gold-chip')),
        help: r(document.querySelector('#inv-rarity-help .helpbtn')), close: r(document.querySelector('#inv-back')), panel: r(document.querySelector('.rarity-filter:not([hidden])')), vw: innerWidth, vh: innerHeight };
    });
    for (const open of [false, true]) {
      if (open) await frame.locator('#inv-rarity-help .helpbtn').click();
      const m = await measure(), where = `${id} ${locale} ${viewport}${open ? ' open' : ''}`;
      type Box = NonNullable<typeof m.gold>;
      const apart = (a: Box, b: Box) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
      expect(!!m.title, `${where}: the title or the arrow shows where it has room`).toBe(m.vh > m.vw || m.vw >= 1000);
      if (m.title) {
        expect(m.clipped, `${where}: the title is not cut`).toBe(false);
        // Centred on the card; only where the gold or the search button take a part of that place, in the middle of the room between them (#3312).
        const middle = (m.card!.l + m.card!.r) / 2, half = (m.title.r - m.title.l) / 2 + m.fold;
        const roomy = middle - half > m.gold!.r && middle + half < m.search!.l;
        expect(Math.abs((m.title.l + m.title.r) / 2 - (roomy ? middle : (m.gold!.r + m.search!.l) / 2)), `${where}: the title is ${roomy ? 'centred on the card' : 'in the middle of the free room'}`).toBeLessThanOrEqual(1.5);
        expect(apart(m.search!, m.title), `${where}: search button clear of the title`).toBe(true);
        expect(apart(m.gold!, m.title), `${where}: gold clear of the title`).toBe(true);
        expect(apart(m.help!, m.title), `${where}: filter clear of the title`).toBe(true);
      }
      expect(apart(m.gold!, m.help!), `${where}: gold clear of the filter`).toBe(true);
      expect(apart(m.gold!, m.search!) && apart(m.search!, m.help!) && apart(m.search!, m.close!), `${where}: the search button stands free`).toBe(true);
      expect(apart(m.gold!, m.close!) && apart(m.help!, m.close!), `${where}: clear of the close X`).toBe(true);
      expect(m.gold!.l >= 0 && m.help!.r <= m.vw && m.gold!.t >= 0, `${where}: on screen`).toBe(true);
      if (open) expect(m.panel && m.panel.l >= 0 && m.panel.r <= m.vw && m.panel.t >= 0 && m.panel.b <= m.vh, `${where}: the open filter is inside the screen`).toBeTruthy();
    }
  }
});

test('wardrobe title row: keyboard order follows the visual order', async ({ page }) => {
  for (const viewport of ['390x844', '1280x800']) {
    const frame = await open(page, 'wardrobe-title-row-many', viewport);
    await frame.locator('#inv-rarity-help .helpbtn').focus();
    await page.keyboard.press('Tab');
    expect(await frame.locator('body').evaluate(() => document.activeElement?.closest('#inv-cats') !== null), `${viewport}: Tab leaves the filter for the category chips`).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await expect(frame.locator('#inv-rarity-help .helpbtn'), `${viewport}: Shift+Tab returns to the filter`).toBeFocused();
  }
});
