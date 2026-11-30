import { expect, test, type FrameLocator, type Page } from '@playwright/test';

// One gold display and the rarity legend in the overlay header (#1238).
async function open(page: Page, id: string, viewport = '1280x800'): Promise<FrameLocator> {
  await page.goto(`/tools/ui-library/index.html?case=${id}&verify=off&viewport=${viewport}`);
  expect(new URL(page.url()).searchParams.get('case'), `case ${id} exists`).toBe(id);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return page.frameLocator('iframe[title="Production UI preview"]');
}

const OVERLAYS = [
  // The shop's header sits on its card; the wardrobe's stands above the figure, in the free area beside or above the sheet (#1556).
  { id: 'shop-featured-in-season', card: '#m-shop', grid: '#shop-grid', tile: '.shopitem', free: false },
  { id: 'wardrobe-owned', card: '#m-inventory', grid: '#inv-grid', tile: '.inv-tile', free: true },
] as const;

test('main menu, shop and wardrobe draw the gold amount with the same coin icon', async ({ page }) => {
  const icons: string[] = [];
  let frame = await open(page, 'home-history-empty');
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
  test(`${o.id}: gold sits at the header's left, "Rarity ?" at its right, clear of ribbon and close X`, async ({ page }) => {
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
      expect(Math.abs(f.gold.t - f.help.t), `${viewport}: one header row`).toBeLessThan(4);
      expect(f.help.l - f.gold.r, `${viewport}: not next to each other`).toBeGreaterThan(40);
      for (const [name, box] of [['gold', f.gold], ['help', f.help]] as const) {
        expect(apart(box, f.ribbon), `${viewport}: ${name} clear of the title ribbon`).toBe(true);
        expect(apart(box, f.close), `${viewport}: ${name} clear of the close X`).toBe(true);
      }
    }
    const frame = await open(page, o.id);
    await expect(frame.locator(`${o.card} .rarity-help .helpbtn`)).toHaveText(/^Seltenheit\s*\?$/);
    await expect(frame.locator(`${o.card} .rarity-help .helpbtn`)).toHaveAccessibleName('Seltenheit, Seltenheiten erklären');
  });

  test(`${o.id}: cards carry no rarity badge, screen readers still hear the tier, the footer keeps the badge (#1353)`, async ({ page }) => {
    const frame = await open(page, o.id);
    const tier = { pebble: 'Kiesel', shell: 'Muschel', starfish: 'Seestern', pearl: 'Perle' } as const;
    // A part with colours opens the wardrobe's variant bar, whose footer leaves out the name; pick one without.
    const card = frame.locator(`${o.grid} ${o.tile}[data-rarity]:not(.on):not(:has(.inv-dots))`).first();
    await expect(card, 'the coloured border stays').toBeVisible();
    await expect(frame.locator(`${o.grid} .rarity-pill`), 'no badge on any card').toHaveCount(0);
    const rarity = (await card.getAttribute('data-rarity')) as keyof typeof tier;
    const button = o.tile === '.shopitem' ? card : card.locator('.inv-main');
    await expect(button).toHaveAccessibleName(new RegExp(`, ${tier[rarity]}\\b`));
    await button.click();
    const footBadge = frame.locator(`${o.card} :is(#shop-foot, .inv-foot) .rarity-pill`);
    await expect(footBadge, 'the footer name keeps its badge').toBeVisible();
    await expect(footBadge).toHaveAccessibleName(tier[rarity]);
    await frame.locator(`${o.card} .rarity-help .helpbtn`).click();
    await expect(frame.locator(`${o.card} .rarity-help .helppanel`), 'the legend still opens from the header').toBeVisible();
  });

  test(`${o.id}: the legend lists the four tiers without prices or note`, async ({ page }) => {
    const frame = await open(page, o.id);
    await frame.locator(`${o.card} .rarity-help .helpbtn`).click();
    const tip = frame.locator(`${o.card} .rarity-help .helppanel`);
    await expect(tip.locator('.rarity-help-row')).toHaveText(['Kiesel', 'Muschel', 'Seestern', 'Perle']);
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
