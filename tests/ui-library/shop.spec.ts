import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';
import { LANGS } from '../../src/i18n';

// Shop in the new look (#1121): the chip row, select-then-buy footer and the grid at phone widths.
async function open(page: Page, id: string, viewport = '1280x800') {
  return navigateCase(page, id, { query: `&verify=off&viewport=${viewport}` });
}

test('the New and Seasonal chips are one row that the arrow keys, Home and End operate, with no category chip (#1684)', async ({ page }) => {
  const frame = await open(page, 'shop-featured-in-season', '390x844');
  const row = frame.locator('#shop-cats');
  await expect(row).toHaveAttribute('role', 'tablist');
  await expect(row).toHaveCSS('flex-wrap', 'nowrap');
  await expect(row.locator('[data-chip]')).toHaveCount(2);
  await frame.locator('#shop-cats [data-chip="featured"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(frame.locator('#shop-cats [data-chip="seasonal:winter"]')).toBeFocused();   // December: Seasonal follows New (#1236)
  await expect(frame.locator('#shop-cats [data-chip="seasonal:winter"]')).toHaveAttribute('aria-selected', 'true');
  await expect(frame.locator('#shop-grid .shopitem').first()).toBeVisible();
  await page.keyboard.press('Home');
  await expect(frame.locator('#shop-cats [data-chip="featured"]')).toBeFocused();
  await page.keyboard.press('End');
  await expect(frame.locator('#shop-cats [data-chip="seasonal:winter"]')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(frame.locator('#shop-cats [data-chip="featured"]')).toBeFocused();
  // Only the active chip is in the Tab cycle.
  await expect(frame.locator('#shop-cats [data-chip][tabindex="0"]')).toHaveCount(1);
});

// #1579: the production catalogue is rendered in the library before exercising the game. Single items with a dearer colour
// are bought in the wardrobe since #1684; no part of the newest release has one.
test('the wardrobe buy footer shows each variant price inside a rarity band', async ({ page }) => {
  const frame = await open(page, 'wardrobe-variant-bar');
  await frame.locator('#inv-cats [data-chip="head-top"]').click();
  await frame.locator('#inv-grid [data-part="cap"]').click();
  await frame.locator('#inv-vbar [data-id="cap:lila"]').click();
  await expect(frame.locator('#inv-buy-price')).toHaveText('160 Gold');
  await expect(frame.locator('#inv-buy')).toBeEnabled();
});

test('a tile selects, the footer shows item, price and Kaufen, and the tile has no buy button', async ({ page }) => {
  const frame = await open(page, 'shop-featured-in-season');
  await expect(frame.locator('#shop-foot')).toBeHidden();
  await expect(frame.locator('#shop-grid [data-buy]')).toHaveCount(0);
  const tile = frame.locator('#shop-grid button.shopitem').first();
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await expect(frame.locator('#shop-foot')).toBeVisible();
  await expect(frame.locator('#shop-buy')).toBeEnabled();
  await tile.click();
  await expect(frame.locator('#shop-foot')).toBeHidden();
});

test('a too expensive item stays selectable: warning price and a disabled button with the missing amount', async ({ page }) => {
  const frame = await open(page, 'shop-too-expensive');
  await expect(frame.locator('#shop-foot .shop-price')).toHaveClass(/\bshort\b/);
  await expect(frame.locator('#shop-foot .shop-price')).toHaveCSS('color', 'rgb(168, 38, 21)');
  await expect(frame.locator('#shop-buy')).toBeDisabled();
  await expect(frame.locator('#shop-buy')).toContainText(/\d/);
});

test('the grid shows three columns at 390px and none of the widths breaks the layout', async ({ page }) => {
  for (const [viewport, columns] of [['390x844', 3], ['320x568', 2]] as const) {
    const frame = await open(page, 'shop-featured-in-season', viewport);
    const facts = await frame.locator('#shop-grid').evaluate(grid => {
      const tops = [...grid.querySelectorAll('.shopitem')].map(t => Math.round(t.getBoundingClientRect().top));
      const card = grid.closest('.cv')!;
      return { columns: tops.filter(t => t === tops[0]).length, overflow: card.scrollWidth - card.clientWidth };
    });
    expect(facts.columns, viewport).toBe(columns);
    expect(facts.overflow, `${viewport}: no sideways scroll`).toBeLessThanOrEqual(1);
  }
});

test('everything bought: the New tab stays and marks every part of the newest release as owned (#1684)', async ({ page }) => {
  const frame = await open(page, 'shop-all-owned');
  await expect(frame.locator('#shop-cats [data-chip="featured"]')).toBeVisible();
  await expect(frame.locator('#shop-grid .shop-empty')).toHaveCount(0);
  await expect(frame.locator('#shop-grid button.shopitem')).toHaveCount(0);
  const card = frame.locator('#shop-grid div.shopitem.owned').first();
  await expect(card.locator('.shop-owned')).toHaveText('Im Besitz');
  await card.click({ force: true });
  await expect(frame.locator('#shop-foot')).toBeHidden();
});

test('rarity borders stay when selected and the header help names all four tiers without prices', async ({ page }) => {
  const frame = await open(page, 'shop-featured-in-season');
  const tile = frame.locator('#shop-grid .shopitem[data-part="beret"]');
  await expect(tile.locator('[role="img"]'), 'no tier badge on the card (#1353)').toHaveCount(0);
  await expect(tile).toHaveAccessibleName(/, Kiesel\b/);
  await expect(tile).toHaveCSS('border-top-color', 'rgb(94, 107, 135)');
  const help = frame.getByRole('button', { name: 'Seltenheit, Seltenheiten erklären' });
  await help.evaluate(el => { el.setAttribute('data-persistent', 'true'); });
  await tile.click();
  await expect(tile).toHaveCSS('border-top-color', 'rgb(94, 107, 135)');
  await expect(help).toHaveAttribute('data-persistent', 'true');
  await frame.getByRole('button', { name: 'Seltenheit, Seltenheiten erklären' }).click();
  const tip = frame.getByRole('tooltip');
  await expect(tip.locator('.rarity-help-row')).toHaveText(['Kiesel', 'Muschel', 'Seestern', 'Perle']);   // no prices (#1238)
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

// The shop's own colour swatches carry the tier too, but no part of the newest release has a dearer colour (#1684).
test('colour choices change the displayed tier in the owned wardrobe', async ({ page }) => {
  const frame = await open(page, 'wardrobe-owned');
  await expect(frame.locator('.inv-tile:has([data-part="cap"])')).toHaveAttribute('data-rarity', 'pebble');
  await frame.locator('#inv-grid [data-part="cap"]').click();
  await frame.locator('#inv-vbar [data-id="cap:lila"]').click();
  await expect(frame.locator('.inv-tile:has([data-part="cap"])')).toHaveAttribute('data-rarity', 'shell');
  await expect(frame.locator('#inv-grid .inv-main[data-part="cap"]')).toHaveAccessibleName(/, Muschel\b/);
  await frame.locator('#inv-no').click();
  await expect(frame.locator('.inv-tile:has([data-part="cap"])')).toHaveAttribute('data-rarity', 'pebble');
});

test('all four tier icons are executable catalogue states', async ({ page }) => {
  await navigateCase(page, 'shop-rarity-help', { query: '&viewport=390x844' });
  await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  await expect(page.locator('#expectations [data-status="pass"]')).toHaveCount(7);
  await expect(frame.getByRole('tooltip')).toBeVisible();
  await expect(frame.locator('.rarity-help-row')).toHaveCount(4);
});

test('free items, level rewards and Gold have no tier, and the tier labels translate', async ({ page }) => {
  let frame = await open(page, 'wardrobe-owned');
  await frame.locator('#inv-cats [data-chip="color"]').click();
  // Cards show a tier by `data-rarity` (border colour) and screen-reader text, not by a badge (#1353): each card must exist and carry neither.
  const noTier = async (part: string, name: string) => {
    const tile = frame.locator(`#inv-grid .inv-tile:has(> .inv-main[data-part="${part}"])`);
    await expect(tile, `${part} card`).toHaveCount(1);
    await expect(tile, `${part} card has no tier`).not.toHaveAttribute('data-rarity');
    // A tier would follow the name after a comma ("Kappe, Kiesel"); a locked card goes on with its lock and price instead.
    await expect(tile.locator('.inv-main'), `${part} name has no tier`).toHaveAccessibleName(new RegExp(`^${name}(?!,)\\b`));
  };
  for (const name of ['Rot', 'Gold']) await noTier(name, name);
  await frame.locator('#inv-cats [data-chip="head-top"]').click();
  await frame.locator('#inv-grid [data-part="cap"]').click();
  await frame.locator('#inv-vbar [data-id="cap:gold"]').click();
  await noTier('cap', 'Kappe');
  await navigateCase(page, 'shop-featured-in-season', { query: '&verify=off&locale=en' });
  frame = page.frameLocator('iframe[title="Production UI preview"]');
  await expect(frame.locator('#shop-grid [data-part="beret"]')).toHaveAccessibleName(/, Pebble\b/);
  await expect(frame.getByRole('button', { name: 'Rarity, Explain rarities' })).toBeVisible();
});

test.describe('shop-sets (#1282)', () => {
  test('finished categories disappear and remaining jump chips and scroll spy follow their headings (#2157)', async ({ page }) => {
    const frame = await open(page, 'shop-sets-owned-hidden', '390x844');
    await expect(frame.locator('#shop-setsec-holidays, #shop-grid .shop-empty')).toHaveCount(0);
    const headings = await frame.locator('#shop-grid .shop-sec').evaluateAll(els => els.map(el => el.id.replace('shop-setsec-', '')));
    const chips = frame.locator('#shop-setcats [data-chip]');
    expect(await chips.evaluateAll(els => els.map(el => (el as HTMLElement).dataset.chip))).toEqual(headings);
    expect(headings.length).toBeGreaterThan(1);
    const next = frame.locator(`#shop-setcats [data-chip="${headings[1]}"]`);
    await next.click();
    await expect(next).toHaveAttribute('aria-selected', 'true');
    await expect(frame.locator(`#shop-setsec-${headings[1]}`)).toBeInViewport();
    await expect.poll(() => frame.locator('#m-shop').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await frame.locator('#m-shop').evaluate(el => { el.scrollTop = 0; });
    await expect(frame.locator(`#shop-setcats [data-chip="${headings[0]}"]`)).toHaveAttribute('aria-selected', 'true');
    // Scroll a remaining heading past the sticky row without using its chip: the scroll spy must select it.
    await frame.locator(`#shop-setsec-${headings[1]}`).evaluate(heading => {
      const screen = document.getElementById('m-shop')!;
      screen.scrollTop += heading.getBoundingClientRect().top - screen.getBoundingClientRect().top;
    });
    await expect(next).toHaveAttribute('aria-selected', 'true');
  });

  test('all finished Sets hand over to the fully bought New tab with one announced empty state (#2157)', async ({ page }) => {
    const frame = await open(page, 'shop-sets-all-complete');
    await expect(frame.locator('#shop-cats [data-chip="sets"], #shop-grid [id^="shop-setsec-"]')).toHaveCount(0);
    await expect(frame.locator('#shop-cats [data-chip="featured"]')).toHaveAttribute('aria-selected', 'true');
    await expect(frame.locator('#shop-grid .shop-empty')).toHaveCount(1);
    await expect(frame.locator('#shop-grid .shop-empty-ic > svg')).toHaveCount(1);
    await expect(frame.locator('#shop-grid [role="status"]')).toHaveCount(1);
  });

  test('the Sets chip follows Seasonal, and buying a set takes the set price once and removes its card (#1967)', async ({ page }) => {
    await navigateCase(page, 'shop-sets', { query: '&viewport=390x844' });
    await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
    // The verified run walks every state (set-bought buys Elf), so buy again on a fresh, unverified mount. The 844 px frame
    // starts about 360 px down the catalog page; with every December set (#1686) the card fills it, so its footer needs a taller page.
    await page.setViewportSize({ width: 1600, height: 1600 });
    const frame = await open(page, 'shop-sets', '390x844');
    await expect(frame.locator('#shop-cats [data-chip="sets"]')).toBeVisible();
    const chips = await frame.locator('#shop-cats [data-chip]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.chip));
    expect(chips.slice(0, 3)).toEqual(['featured', 'seasonal:winter', 'sets']);
    const elf = frame.locator('#shop-grid .shop-set[data-part="set:elf"]');
    const price = Number((await elf.locator('.shop-price').textContent())!.replace(/\D/g, ''));
    const full = Number((await elf.locator('.shop-set-full').textContent())!.replace(/\D/g, ''));
    expect(price).toBe(Math.floor(full * 0.8));
    const gold = Number(await frame.locator('#shop-gold').textContent());
    await elf.click();
    await expect(frame.locator('#shop-status')).toContainText(`${price} Gold`);
    await frame.locator('#shop-buy').click();
    await expect(frame.locator('#shop-gold')).toHaveText(String(gold - price));
    // "Show owned items in the shop" is off by default: the complete set leaves, focus moves to the next card (#1967 AC-5).
    await expect(frame.locator('#shop-grid [data-part="set:elf"]')).toHaveCount(0);
    await expect(frame.locator('#shop-foot')).toBeHidden();
    await expect(frame.locator('#shop-grid button.shop-set:focus')).toHaveCount(1);
    // Santa is still open, so the tab stays.
    await expect(frame.locator('#shop-grid button.shop-set[data-part="set:santa"]')).toBeVisible();
  });

  test('a set card reads as one line: set name, each part with its state, the price once', async ({ page }) => {
    const frame = await open(page, 'shop-sets');
    // Each entry is quoted as a whole: the ": " after a part name would otherwise read as a YAML mapping.
    await expect(frame.locator('#shop-grid')).toMatchAriaSnapshot(`
      - tabpanel "Sets":
        - 'button "Weihnachtsmann, Perle, Weihnachtsmütze: Nicht im Besitz, Weißer Weihnachtsbart: Im Besitz, Weihnachtsmannanzug: Nicht im Besitz, 456 Gold statt 570 Gold"'
        - 'button "Weihnachtself, Perle, Elfenmütze: Nicht im Besitz, Elfenanzug: Nicht im Besitz, 456 Gold statt 570 Gold"'
    `);
  });

  test('the set cards fit a 320px phone without sideways scroll', async ({ page }) => {
    const frame = await open(page, 'shop-sets', '320x568');
    const overflow = await frame.locator('#shop-grid').evaluate(grid => { const card = grid.closest('.cv')!; return card.scrollWidth - card.clientWidth; });
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(frame.locator('#shop-grid .shop-set[data-part="set:santa"] canvas')).toHaveCount(1);
  });

  // #1966: the set's buy bar lists its parts and the saving; the caption may wrap, the strip scrolls sideways, the buy button stays whole.
  for (const viewport of ['320x568', '390x844', '844x390', '1280x800']) {
    test(`the set buy bar fits at ${viewport}: caption inside the bar, buy button whole and on screen`, async ({ page }) => {
      const frame = await open(page, 'shop-set-bar-some-owned', viewport);
      const fit = await frame.locator('#shop-foot').evaluate(bar => {
        const box = bar.getBoundingClientRect(), buy = bar.querySelector('#shop-buy')!.getBoundingClientRect();
        const line = [...bar.querySelectorAll('.item-foot-line > *')].map(el => el.getBoundingClientRect());
        const strip = bar.querySelector<HTMLElement>('.item-bar-strip')!;
        return {
          buyInside: buy.left >= box.left - 1 && buy.right <= box.right + 1 && buy.top >= box.top - 1 && buy.bottom <= box.bottom + 1 && buy.bottom <= innerHeight + 1,
          buyText: (bar.querySelector<HTMLElement>('#shop-buy')!.scrollWidth - bar.querySelector<HTMLElement>('#shop-buy')!.clientWidth),
          lineInside: line.every(r => r.left >= box.left - 1 && r.right <= box.right + 1),
          stripBeforeBuy: strip.getBoundingClientRect().right <= buy.left + 1,
          parts: strip.querySelectorAll('.set-part').length,
          cardOverflow: bar.closest('.cv')!.scrollWidth - bar.closest('.cv')!.clientWidth,
        };
      });
      expect(fit).toEqual({ buyInside: true, buyText: 0, lineInside: true, stripBeforeBuy: true, parts: 3, cardOverflow: 0 });
    });
  }

  for (const id of ['shop-sets', 'shop-sets-complete', 'shop-sets-owned-hidden', 'shop-owned-hidden', 'shop-all-owned-hidden', 'shop-seasonal-complete', 'shop-all-bought', 'shop-sets-too-expensive', 'shop-sets-out-of-season', 'shop-sets-all-complete', 'shop-set-bar-some-owned', 'shop-set-bar-none-owned']) {
    test(`${id} passes its expectations`, async ({ page }) => {
      await navigateCase(page, id, { query: '&viewport=390x844' });
      await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
      await expect(page.locator('#expectations [data-status="pass"]').first()).toBeVisible();
    });
  }
});

test.describe('wardrobe-sets (#1282)', () => {
  test('1976 only complete sets appear; partial sets and ownership counts are absent', async ({ page }) => {
    const frame = await open(page, 'wardrobe-sets', '320x568');
    const grid = frame.locator('#inv-grid');
    await expect(grid.locator('.inv-set')).toHaveCount(4);
    for (const id of ['santa', 'elf', 'snowman', 'sandcastle']) {
      await expect(grid.locator(`.inv-set[data-set="${id}"]`)).toHaveClass(/\bcomplete\b/);
    }
    await expect(grid.locator('.inv-set[data-set="lifeguard"], .inv-set[data-set="ninja"], .inv-set[data-set="hawaii"], .inv-set[data-set="rapper"]')).toHaveCount(0);
    await expect(grid.locator('.inv-set-count')).toHaveCount(0);
    await expect(grid.locator('.inv-set[data-set="santa"] canvas')).toHaveAttribute('data-set-thumb', 'santahat santabeard santaoutfit');
    await expect(grid.locator('.inv-set[data-set="snowman"] canvas')).toHaveAttribute('data-set-thumb', 'carrotnose charcoaleyes bobblebeanie color:Schneemann ball:snowball');
  });

  test('Wear set dresses a complete set and resets the other slots (#1974)', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1600 });
    await navigateCase(page, 'wardrobe-sets', { query: '&viewport=390x844' });
    await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
    // The verified run walks every state (set-worn wears Santa), so wear again on a fresh, unverified mount.
    const frame = await open(page, 'wardrobe-sets', '390x844');
    const chips = await frame.locator('#inv-cats [data-chip]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.chip));
    expect(chips.at(-1), 'the Sets chip comes after the item categories').toBe('sets');
    const santa = frame.locator('#inv-grid .inv-set[data-set="santa"]');
    await expect(santa).not.toHaveClass(/\bon\b/);
    await santa.getByRole('button').click();
    await expect(santa).toHaveClass(/\bon\b/);
    await expect(santa.getByRole('button')).toBeFocused();
    const worn = async (chip: string, part: string) => {
      await frame.locator(`#inv-cats [data-chip="${chip}"]`).click();
      await expect(frame.locator(`#inv-grid .inv-tile.on .inv-main[data-part="${part}"]`), `${chip} wears ${part}`).toHaveCount(1);
    };
    const bare = async (chip: string, why: string) => {
      await frame.locator(`#inv-cats [data-chip="${chip}"]`).click();
      await expect(frame.locator('#inv-grid .inv-tile.on .inv-main[data-none]'), why).toHaveCount(1);
    };
    await worn('head-top', 'santahat');   // replaced the cap
    await worn('mouth', 'santabeard');
    // #1974: the set puts on its look as a whole; slots it does not cover go back to empty.
    await frame.locator('#inv-cats [data-chip="hair"]').click();   // hair has no empty tile: the default head stands in
    await expect(frame.locator('#inv-grid .inv-tile.on .inv-main[data-part="curls"]'), 'the curls come off').toHaveCount(0);
    await bare('eye-line', 'the sunglasses come off');
    await bare('neck', 'the lei comes off');
    await worn('body', 'santaoutfit');
  });

  test('a complete wardrobe set keeps the set name, wear action and spoken completion', async ({ page }) => {
    const frame = await open(page, 'wardrobe-sets');
    const santa = frame.locator('#inv-grid .inv-set[data-set="santa"]');
    await expect(santa).toHaveAccessibleName('Weihnachtsmann , Perle');
    await expect(santa.getByRole('button')).toHaveAccessibleName('Set anlegen: Weihnachtsmann');
    await expect(santa.locator('> span.sr-only')).toHaveText('Weihnachtsmütze: Im Besitz, Weißer Weihnachtsbart: Im Besitz, Weihnachtsmannanzug: Im Besitz, Set komplett');
    await expect(santa.locator('.inv-set-count')).toHaveCount(0);
  });

  test('the wardrobe set cards fit a 320px phone without sideways scroll', async ({ page }) => {
    const frame = await open(page, 'wardrobe-sets', '320x568');
    const overflow = await frame.locator('#inv-grid').evaluate(grid => grid.scrollWidth - grid.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(frame.locator('#inv-grid .inv-set[data-set="santa"] canvas')).toHaveCount(1);
  });

  test('wardrobe-sets-none passes its expectations', async ({ page }) => {
    await navigateCase(page, 'wardrobe-sets-none', { query: '&viewport=390x844' });
    await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
    await expect(page.locator('#expectations [data-status="pass"]').first()).toBeVisible();
  });
});

// #1816: a set card is one item-sized card with one dressed wobble and its rarest part's border, in the shop and the wardrobe.
for (const [id, gridId, cardSelector, regularClass] of [
  ['shop-sets', 'shop-grid', '.shop-set[data-part="set:santa"]', 'shopitem'],
  ['wardrobe-sets', 'inv-grid', '.inv-set[data-set="santa"]', 'inv-tile'],
] as const) {
  test(`${id}: one dressed wobble, item-sized card and rarest-part border (#1816)`, async ({ page }) => {
    const frame = await open(page, id, '390x844');
    const facts = await frame.locator(`#${gridId}`).evaluate((grid, { cardSelector, regularClass }) => {
      const card = grid.querySelector<HTMLElement>(cardSelector)!;
      const peer = document.createElement('div'); peer.className = regularClass;
      peer.innerHTML = regularClass === 'shopitem' ? '<canvas class="ic"></canvas><span class="cosmetic-name"><b>Item</b></span><small>100 Gold</small>' : '<button class="inv-main"><canvas></canvas><span class="cosmetic-name"><b>Item</b></span></button>';
      grid.insertBefore(peer, card);
      const a = card.getBoundingClientRect(), b = peer.getBoundingClientRect();
      const result = { canvas: card.querySelectorAll('canvas').length, width: a.width, height: a.height, regularWidth: b.width, regularHeight: b.height, rarity: card.dataset.rarity ?? null };
      peer.remove(); return result;
    }, { cardSelector, regularClass });
    expect(facts.canvas).toBe(1);
    expect(facts.width).toBeCloseTo(facts.regularWidth, 1);
    expect(facts.height).toBeCloseTo(facts.regularHeight, 1);
    expect(facts.rarity).toBe('pearl');
    const card = frame.locator(`#${gridId} ${cardSelector}`).first();
    await expect(card.locator('canvas[data-set-thumb]')).toHaveAttribute('data-set-thumb', 'santahat santabeard santaoutfit');
    await expect(card).toContainText('Weihnachtsmütze:');
    await expect(card).toContainText('Weißer Weihnachtsbart:');
    await expect(card).toContainText('Weihnachtsmannanzug:');
  });
}

// #2071 AC-3: complete season/New tabs, the all-finished Sets handover (#2157) and the whole shop fit in every language.
for (const viewport of ['568x320', '390x844']) {
  test(`${viewport}: the empty state of a complete tab fits in all languages`, async ({ page }) => {
    for (const locale of LANGS) {
      for (const id of ['shop-seasonal-complete', 'shop-all-owned-hidden', 'shop-sets-all-complete', 'shop-all-bought']) {
        const frame = await navigateCase(page, id, { query: `&verify=off&viewport=${viewport}&locale=${locale}` });
        const empty = frame.locator('#shop-grid .shop-empty').first();
        await expect(empty, `${locale} ${id}`).toBeVisible();
        const fit = await empty.evaluate(el => {
          const card = el.closest('.cv')!, box = el.getBoundingClientRect(), text = el.querySelector('p')!, icon = el.querySelector('.shop-empty-ic')!.getBoundingClientRect();
          const range = document.createRange(); range.selectNodeContents(text);
          const line = range.getBoundingClientRect(), c = card.getBoundingClientRect();
          return { cardOverflow: card.scrollWidth - card.clientWidth, textInside: line.left >= box.left - 0.5 && line.right <= box.right + 0.5, inCard: box.left >= c.left && box.right <= c.right, iconAbove: icon.bottom <= line.top + 0.5, icon: icon.width > 0 };
        });
        expect(fit, `${locale} ${id}`).toEqual({ cardOverflow: 0, textInside: true, inCard: true, iconAbove: true, icon: true });
        await expect(frame.locator('#shop-grid [role="status"]'), `${locale} ${id}: announced once`).toHaveCount(1);
      }
    }
  });
}
