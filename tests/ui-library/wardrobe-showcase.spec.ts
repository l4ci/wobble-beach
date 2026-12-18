import { expect, test, type Page } from '@playwright/test';
import { openCase } from './open-case';
import { setSeason } from '../../src/profile/cosmetic-sets';
import { COSMETIC_SETS, SET_CATEGORIES } from '../../src/data/cosmetic-sets';

async function open(page: Page, id: string, viewport = '390x844') {
  await page.setViewportSize({ width: 1600, height: 1600 });
  return openCase(page, id, { query: `&verify=off&viewport=${viewport}` });
}

const winterSets = COSMETIC_SETS.filter(set => !setSeason(set) || setSeason(set) === 'winter' || setSeason(set) === 'christmas');
const permanentSets = COSMETIC_SETS.filter(set => !setSeason(set));
const winterCategories = SET_CATEGORIES.filter(category => winterSets.some(set => set.category === category));
const winterHeadings = [...winterCategories.filter(category => category === 'holidays'), ...winterCategories.filter(category => category !== 'holidays')];

for (const viewport of ['320x568', '390x844', '1280x800']) {
  test(`current and permanent Sets stay grouped, with one dressed thumbnail at ${viewport}`, async ({ page }) => {
    const frame = await open(page, 'wardrobe-sets', viewport);
    await expect(frame.locator('#inv-grid .inv-set')).toHaveCount(winterSets.length);
    await expect(frame.locator('#inv-grid .inv-set.complete')).toHaveCount(4);
    for (const id of ['santa', 'elf', 'snowman']) await expect(frame.locator(`.inv-set[data-set="${id}"]`)).toHaveCount(1);
    await expect(frame.locator('.inv-set[data-set="mummy"]')).toHaveCount(0);
    await expect(frame.locator('#inv-cats [data-chip="sets"]')).toHaveCount(1);
    const headings = await frame.locator('#inv-grid > .inv-setsec').evaluateAll(els => els.map(el => el.id.replace('inv-setsec-', '')));
    expect(headings).toEqual(winterHeadings);
    const santa = frame.locator('.inv-set[data-set="santa"]');
    await expect(santa.locator('canvas')).toHaveCount(1);
    await expect(santa.locator('canvas')).toHaveAttribute('data-set-thumb', 'santahat santabeard santaoutfit');
    await expect(santa).toHaveAttribute('data-rarity', 'pearl');
    await expect(santa.locator('[data-wear-set]')).toHaveAccessibleName('Set anlegen: Weihnachtsmann');
    const snowman = frame.locator('.inv-set[data-set="snowman"] canvas');
    await expect(snowman).toHaveAttribute('data-set-thumb', 'carrotnose charcoaleyes bobblebeanie color:Schneemann ball:snowball');
    expect(await frame.locator('#inv-grid').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  });
}

// #2512: the struck-through old price and the new price each keep one line box on a discounted set card.
for (const viewport of ['320x568', '390x844', '1280x800']) {
  for (const id of ['wardrobe-seasonal', 'wardrobe-sets-incomplete']) {
    test(`discounted set card prices stay on one line each in ${id} at ${viewport}`, async ({ page }) => {
      const frame = await open(page, id, viewport);
      const prices = frame.locator('#inv-grid .inv-set-prices:has(s)');
      await expect(prices.first()).toBeVisible();
      const lines = await prices.evaluateAll(els => els.flatMap(el => [...el.querySelectorAll(':scope > span, :scope > s')]
        .map(part => `${el.closest('.inv-set')?.getAttribute('data-set')} ${part.tagName} ${part.getClientRects().length}`)));
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.filter(line => !line.endsWith(' 1'))).toEqual([]);
    });
  }
}

test('buying an incomplete set charges once, retains its complete card and wears its look', async ({ page }) => {
  const frame = await open(page, 'wardrobe-sets-incomplete');
  const elf = frame.locator('.inv-set[data-set="elf"]');
  const gold = Number(await frame.locator('#inv-gold').textContent());
  const price = Number((await frame.locator('#inv-foot .item-foot-price').textContent())!.replace(/\D/g, ''));
  await expect(frame.locator('#inv-foot .set-part')).toHaveCount(2);
  await expect(frame.locator('#inv-foot .item-foot-save')).toBeVisible();
  await frame.locator('#inv-buy').click();
  await expect(elf).toHaveClass(/\bcomplete\b/);
  await expect(frame.locator('#inv-gold')).toHaveText(String(gold - price));
  await expect(elf.locator('[data-wear-set="elf"]')).toBeVisible();
  await elf.locator('[data-wear-set="elf"]').click();
  await expect(elf).toHaveClass(/\bon\b/);
  await expect(elf.locator('[data-wear-set="elf"]')).toBeFocused();
  await frame.locator('#inv-cats [data-chip="head-top"]').click();
  await expect(frame.locator('.inv-tile.on [data-part="elfhat"]')).toHaveCount(1);
});

test('complete sets wear their whole look and reset uncovered slots', async ({ page }) => {
  const frame = await open(page, 'wardrobe-sets');
  await frame.locator('#inv-cats [data-chip="hair"]').click();
  await expect(frame.locator('.inv-tile.on [data-part="curls"]')).toHaveCount(1);
  await frame.locator('#inv-cats [data-chip="sets"]').click();
  await frame.locator('[data-wear-set="santa"]').click();
  for (const [tab, part] of [['head-top', 'santahat'], ['mouth', 'santabeard'], ['body', 'santaoutfit']]) {
    await frame.locator(`#inv-cats [data-chip="${tab}"]`).click();
    await expect(frame.locator(`.inv-tile.on [data-part="${part}"]`)).toHaveCount(1);
  }
  await frame.locator('#inv-cats [data-chip="hair"]').click();
  await expect(frame.locator('.inv-tile.on [data-part="curls"]')).toHaveCount(0);
  for (const tab of ['neck', 'eye-line']) {
    await frame.locator(`#inv-cats [data-chip="${tab}"]`).click();
    await expect(frame.locator('.inv-tile.on [data-none]')).toHaveCount(1);
  }
});

for (const id of ['wardrobe-sets-too-expensive', 'wardrobe-sets-buy-pending']) {
  test(`${id} blocks unavailable purchases while retaining current sets`, async ({ page }) => {
    const frame = await open(page, id);
    await expect(frame.locator('#inv-grid .inv-set')).toHaveCount(winterSets.length);
    await expect(frame.locator('#inv-buy')).toBeDisabled();
    if (id.endsWith('too-expensive')) await expect(frame.locator('#inv-foot .item-bar-earning')).toBeVisible();
  });
}

test('all owned retains New tiles and complete Sets instead of an empty tab', async ({ page }) => {
  const frame = await open(page, 'wardrobe-all-owned');
  await expect(frame.locator('#inv-grid .inv-tile.locked')).toHaveCount(0);
  expect(await frame.locator('#inv-grid .inv-tile').count()).toBeGreaterThan(0);
  await frame.locator('#inv-cats [data-chip="sets"]').click();
  await expect(frame.locator('#inv-grid .inv-set.complete')).toHaveCount(COSMETIC_SETS.length);
});

for (const [id, first] of [['wardrobe-no-new', 'sets'], ['wardrobe-no-new-season', 'seasonal:winter']]) {
  test(`${id} falls back to ${first} with no New release`, async ({ page }) => {
    const frame = await open(page, id);
    await expect(frame.locator('#inv-cats [data-chip="featured"]')).toHaveCount(0);
    await expect(frame.locator('#inv-cats [data-chip]').first()).toHaveAttribute('data-chip', first);
    await expect(frame.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', first);
  });
}

test('rarity legend exposes every live tier as executable wardrobe states', async ({ page }) => {
  await openCase(page, 'wardrobe-rarity-help', { query: '&viewport=390x844' });
  await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
  await expect(page.locator('#expectations [data-status="pass"]')).toHaveCount(6);
  await expect(page.frameLocator('iframe').locator('.rarity-help-row [id^="rarity-filter-name-"]')).toHaveText(['Kiesel', 'Muschel', 'Seestern', 'Perle']);
});

for (const id of ['wardrobe-new', 'wardrobe-seasonal', 'wardrobe-season-overlap', 'wardrobe-sets', 'wardrobe-set-bar-some-owned', 'wardrobe-sets-incomplete', 'wardrobe-sets-too-expensive', 'wardrobe-sets-out-of-season', 'wardrobe-sets-owned-out-of-season', 'wardrobe-sets-zero-saving', 'wardrobe-sets-buy-pending', 'wardrobe-all-owned', 'wardrobe-no-new', 'wardrobe-no-new-season']) {
  test(`${id} verifies every declared state`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1600 });
    await openCase(page, id, { query: '&viewport=390x844' });
    await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
    await expect(page.locator('#expectations [data-status="pass"]').first()).toBeVisible();
  });
}

for (const viewport of ['320x568', '390x844', '844x390', '1280x800']) test(`set bar keeps owned parts and saving within the viewport at ${viewport}`, async ({ page }) => {
  const frame = await open(page, 'wardrobe-set-bar-some-owned', viewport);
  await expect(frame.locator('#inv-foot .set-part')).toHaveCount(3);
  await expect(frame.locator('#inv-foot .set-part.owned')).toHaveCount(1);
  await expect(frame.locator('#inv-foot .item-foot-save')).toBeVisible();
  const fit = await frame.locator('#inv-foot').evaluate(bar => {
    const b = bar.getBoundingClientRect(), buy = bar.querySelector('#inv-buy')!.getBoundingClientRect();
    const name = bar.querySelector('.item-foot-line')!.getBoundingClientRect();
    return { buyInside: buy.left >= b.left && buy.right <= b.right && buy.bottom <= innerHeight, captionInside: name.left >= b.left && name.right <= b.right, overflow: bar.scrollWidth - bar.clientWidth };
  });
  expect(fit).toEqual({ buyInside: true, captionInside: true, overflow: 0 });
});

// #2610: a set that is not fully owned puts all its parts on the wobble as one trial (the fixture logs the port call).
test('selecting a partly owned set tries on every set part, in the Sets tab and in the season tab', async ({ page }) => {
  const all = '["santahat","santabeard","santaoutfit"]';
  let frame = await open(page, 'wardrobe-set-bar-some-owned');
  await expect(page.locator('#events')).toContainText(`profile.preview: ${all}`);
  await frame.locator('#inv-cats [data-chip="head-top"]').click();
  await expect(page.locator('#events')).toContainText('profile.clearPreview');
  frame = await open(page, 'wardrobe-seasonal');
  await frame.locator('#inv-grid [data-buy-set="santa"]').click();
  await expect(page.locator('#events')).toContainText(`profile.preview: ${all}`);
  await frame.locator('#inv-grid [data-part="santahat"]').click();
  await expect(page.locator('#events')).toContainText('profile.preview: ["santahat"]');
});

test('variant choices update the card rarity and Cancel restores it', async ({ page }) => {
  const frame = await open(page, 'wardrobe-owned');
  const cap = frame.locator('.inv-tile:has([data-part="cap"])');
  await expect(cap).toHaveAttribute('data-rarity', 'pebble');
  await frame.locator('#inv-grid [data-part="cap"]').click();
  await frame.locator('#inv-vbar [data-id="cap:lila"]').click();
  await expect(cap).toHaveAttribute('data-rarity', 'shell');
  await expect(frame.locator('#inv-grid [data-part="cap"]')).toHaveAccessibleName(/, Muschel\b/);
  await frame.locator('#inv-no').click();
  await expect(cap).toHaveAttribute('data-rarity', 'pebble');
});

test('free and level items have no rarity tier; paid tiers translate', async ({ page }) => {
  let frame = await open(page, 'wardrobe-owned');
  await frame.locator('#inv-cats [data-chip="color"]').click();
  for (const part of ['Rot', 'Gold']) await expect(frame.locator(`.inv-tile:has([data-part="${part}"])`)).not.toHaveAttribute('data-rarity');
  await frame.locator('#inv-cats [data-chip="head-top"]').click();
  await frame.locator('#inv-grid [data-part="cap"]').click();
  await frame.locator('#inv-vbar [data-id="cap:gold"]').click();
  await expect(frame.locator('.inv-tile:has([data-part="cap"])')).not.toHaveAttribute('data-rarity');
  frame = await openCase(page, 'wardrobe-owned', { query: '&verify=off&locale=en' });
  await expect(frame.locator('#inv-grid [data-part="beret"]')).toHaveAccessibleName(/, Pebble\b/);
  await expect(frame.getByRole('button', { name: 'Rarity' })).toBeVisible();
});


test('unowned seasonal sets stay hidden outside their season', async ({ page }) => {
  const frame = await open(page, 'wardrobe-sets-out-of-season');
  await expect(frame.locator('#inv-grid .inv-set')).toHaveCount(permanentSets.length);
  for (const id of ['santa', 'elf', 'snowman', 'mummy']) await expect(frame.locator(`.inv-set[data-set="${id}"]`)).toHaveCount(0);
  await expect(frame.locator('[data-buy-set="chef"]').first()).toBeVisible();
  await expect(frame.locator('#inv-buy')).toBeEnabled();
});

for (const viewport of ['320x568', '1280x800']) test(`outside their season only complete seasonal sets show, with Wear, at ${viewport}`, async ({ page }) => {
  const frame = await open(page, 'wardrobe-sets-owned-out-of-season', viewport);
  await expect(frame.locator('.inv-set[data-set="elf"]')).toBeVisible();
  await expect(frame.locator('.inv-set[data-set="santa"]')).toHaveCount(0);
  await expect(frame.locator('.inv-set[data-set="snowman"]')).toHaveCount(0);
  await frame.locator('[data-wear-set="elf"]').click();
  await expect(frame.locator('.inv-set[data-set="elf"]')).toHaveClass(/\bon\b/);
  await expect(frame.locator('#inv-foot')).toBeHidden();
  expect(await frame.locator('#inv-grid').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

for (const zero of [false, true]) test(`set card and bar render ${zero ? 'zero' : 'positive'} saving metadata`, async ({ page }) => {
  const frame = await open(page, zero ? 'wardrobe-sets-zero-saving' : 'wardrobe-sets-incomplete');
  const id = zero ? 'chef' : 'elf';
  await expect(frame.locator(`.inv-set[data-set="${id}"] .inv-set-prices s`)).toHaveCount(zero ? 0 : 1);
  if (zero) await frame.locator(`[data-buy-set="${id}"]`).click();
  await expect(frame.locator('#inv-foot')).toBeVisible();
  await expect(frame.locator('#inv-foot .item-foot-full, #inv-foot .item-foot-save')).toHaveCount(zero ? 0 : 2);
  if (zero) await expect(frame.locator('#inv-foot .item-foot-price')).toHaveText('0 Gold');
});


test('wardrobe rarity switches reveal locked tiles and preserve owned items', async ({ page }) => {
  const frame = await open(page, 'wardrobe-rarity-locked');
  await expect(frame.locator('[data-part="knightarmor"]')).toBeVisible();
  await expect(frame.locator('.inv-tile.locked[data-rarity="pearl"]')).toHaveCount(0);
  await frame.locator('#inv-rarity-help .helpbtn').click();
  await expect(frame.locator('.rarity-filter [role="switch"]')).toHaveCount(4);
  // #2609: the rows use the shared switch (as Settings), not a native checkbox that `#menu input` restyled into a ring.
  await expect(frame.locator('.rarity-filter input')).toHaveCount(0);
  await expect(frame.locator('.rarity-filter .swhost > button.swt[role="switch"]')).toHaveCount(4);
  for (const rarity of ['pebble', 'shell', 'starfish', 'pearl']) {
    const row = await frame.locator(`.rarity-filter .rarity-help-row[data-rarity="${rarity}"]`).boundingBox(), sw = await frame.locator(`[data-filter-rarity="${rarity}"]`).boundingBox();
    expect(Math.abs(sw!.y + sw!.height / 2 - (row!.y + row!.height / 2)), `${rarity} switch is centred in its row`).toBeLessThanOrEqual(1);
    expect(Math.abs(row!.x + row!.width - (sw!.x + sw!.width)), `${rarity} switch is right-aligned`).toBeLessThanOrEqual(1);
  }
  await expect(frame.locator('.rarity-filter [role="switch"][aria-checked="true"]')).toHaveCount(1);
  await expect(frame.locator('.rarity-filter small:not([hidden])')).toHaveText(['ab Level 10', 'ab Level 20', 'ab Level 30']);
  for (const rarity of ['shell', 'starfish', 'pearl']) await expect(frame.locator(`.rarity-filter [data-rarity="${rarity}"] small`)).toHaveCount(1);
  await expect(frame.locator('#inv-grid')).not.toContainText('ab Level');
  // A tap on the row (name or pill) switches it, as before; the row adds no focus stop and the switch is the one control.
  const shell = frame.locator('[data-filter-rarity="shell"]');
  await expect(frame.locator('.rarity-filter [tabindex]')).toHaveCount(0);
  await frame.locator('.rarity-filter .rarity-help-row[data-rarity="shell"] .rarity-pill').click();
  await expect(shell).toHaveAttribute('aria-checked', 'true');
  await frame.locator('.rarity-filter .rarity-help-row[data-rarity="shell"] [id^="rarity-filter-name-"]').click();
  await expect(shell).toHaveAttribute('aria-checked', 'false');
  await shell.click();
  await expect(shell).toHaveAttribute('aria-checked', 'true');
  await shell.click();
  await expect(shell).toHaveAttribute('aria-checked', 'false');
  const pearl = frame.locator('[data-filter-rarity="pearl"]');
  await expect(pearl).not.toBeChecked();
  await expect(frame.locator('.rarity-filter [data-rarity="pearl"] small')).toHaveText('ab Level 30');
  await pearl.check();
  await expect(frame.locator('.inv-tile.locked[data-rarity="pearl"]').first()).toBeVisible();
  await frame.locator('.inv-tile.locked[data-rarity="pearl"] .inv-main').first().click();
  await expect(frame.locator('#inv-buy')).toBeDisabled();
  await expect(frame.locator('#inv-buy')).toContainText('30');
  await frame.locator('#inv-rarity-help .helpbtn').click();
  await pearl.uncheck();
  await expect(frame.locator('[data-part="knightarmor"]')).toBeVisible();
  await frame.locator('[data-filter-rarity="pebble"]').uncheck();
  await expect(frame.locator('.inv-tile[data-rarity="pebble"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(frame.locator('.rarity-filter')).toBeHidden();
  await frame.locator('#inv-back').click();
  await frame.locator('#m-inv1').click();
  await frame.locator('#inv-rarity-help .helpbtn').click();
  await expect(pearl).not.toBeChecked();
  await expect(frame.locator('[data-filter-rarity="pebble"]')).toBeChecked();
});

test('wardrobe rarity filter clears landscape safe areas and every switch remains reachable', async ({ page, context }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const insets = { top: 59, right: 59, bottom: 34, left: 47 };
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await openCase(page, 'wardrobe-rarity-locked', { frame: true, query: '&verify=off' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getComputedTiming().iterations === Infinity) animation.cancel(); else animation.finish();
    }
  });
  await page.locator('#inv-rarity-help .helpbtn').click();
  const panel = page.locator('.rarity-filter');
  const bounds = await panel.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(insets.left);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(844 - insets.right);
  expect(bounds!.y).toBeGreaterThanOrEqual(insets.top);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(390 - insets.bottom);
  const switches = panel.locator('[role="switch"]');
  await expect(switches).toHaveCount(4);
  for (const input of await switches.all()) {
    await input.scrollIntoViewIfNeeded();
    // Check after the browser has delivered the scroll event to the floating panel.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    expect(await input.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }), 'each switch receives a tap after scrolling').toBe(true);
    await input.check();
    await expect(input).toBeChecked();
  }
});
