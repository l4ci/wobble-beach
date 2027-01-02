import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { expect, test } from '../support/test';
import { PRESETS, unlockedWardrobe } from './presets';
import { editProfiles } from './seed-save';
import { menuFactor } from './menu-scale';

// Both input paths exercise the last locked ball, which can cost more than playerGold holds.
const ballShopPreset = editProfiles(unlockedWardrobe(PRESETS.playerGold), p => ({
  ...p, stats: { ...(p.stats as object), gold: 1000, goldEarned: 1000 },
}));

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    for (const [width, height] of [[1280, 800], [1024, 768], [1024, 1366], [393, 851], [320, 568], [844, 390]]) {
      test(`wardrobe controls ${width}x${height} @desktop`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await seedPage(page, { preset: ballShopPreset });
        await page.goto('/dist/index.html');
        await settleHome(page);
        await page.click('#m-inv1');
        const back = page.locator('#inv-back');
        // #1122: the back action is the shared close X on the panel's top right corner, a 32px target; 44px upright (#2934).
        await expect(back).toBeInViewport({ ratio: 1 });
        const x = (await back.boundingBox())!, panel = (await page.locator('#cardwrap').boundingBox())!;
        // The menu factor times 32 (rounded to whole window pixels: 38 at 1280x800, 37 at 1024x768), 24 and 16.
        const k = await menuFactor(page);
        expect(Math.round(x.width)).toBe(Math.round((height > width ? 44 : 32) * k));
        expect(x.x + x.width).toBeGreaterThan(panel.x + panel.width - 24 * k);
        expect(x.y).toBeLessThan(panel.y + 16 * k);
        await page.locator('[data-chip="ball"]').click();
        const tile = page.locator('.inv-tile.locked .inv-main').last(); // unowned seasonal items are not listed (#1236)
        const part = await tile.getAttribute('data-part');
        await tile.focus();
        await tile.press('Enter');
        const initiator = page.locator(`.inv-main[data-part="${part}"]`);
        await expect(initiator).toBeFocused();
        await expect(page.locator('#inv-buybar')).toBeVisible();
        // Below the grid minimum (#1122) the sheet scrolls: measure at its end, where the sticky bar sits under the grid.
        await page.evaluate(() => { const sheet = document.querySelector('#m-inventory')!; sheet.scrollTop = sheet.scrollHeight; });
        const bounds = await page.evaluate(() => {
          const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().toJSON();
          return { bar: rect('#inv-buybar'), foot: rect('.inv-foot'), grid: rect('#inv-grid'), cats: rect('#inv-cats'), panel: rect('#cardwrap') };
        });
        // The footer sits on the sheet's bottom edge; its one line keeps the bar inside it (#1556).
        expect(Math.abs(bounds.foot.bottom - height)).toBeLessThanOrEqual(4);
        expect(bounds.bar.bottom).toBeLessThanOrEqual(bounds.foot.bottom);
        expect(bounds.bar.left).toBeGreaterThanOrEqual(bounds.panel.left);
        expect(bounds.bar.right).toBeLessThanOrEqual(bounds.panel.right);
        expect(bounds.grid.bottom).toBeLessThanOrEqual(bounds.bar.top);
        // The bar stands below the category row; beside the column (#2934) it takes the items' side only.
        if (height > width) expect(bounds.cats.bottom).toBeLessThanOrEqual(bounds.bar.top);
        else expect(bounds.cats.right).toBeLessThanOrEqual(bounds.foot.left + 0.5);
        await initiator.scrollIntoViewIfNeeded();
        await expect(initiator).toBeInViewport({ ratio: 0.99 });
        // Viewport visibility does not prove the tile sits inside the grid: the buy bar overlays the
        // grid's lower edge, and the grid or card may still be scrolling. Compare live rects until settled.
        await expect.poll(() => page.evaluate(part => {
          const tile = document.querySelector(`.inv-main[data-part="${part}"]`)!.getBoundingClientRect();
          const grid = document.querySelector('#inv-grid')!.getBoundingClientRect();
          const inside = tile.top >= grid.top - 1 && tile.bottom <= grid.bottom + 1;
          return inside ? 'inside' : `tile ${tile.top}..${tile.bottom} outside grid ${grid.top}..${grid.bottom}`;
        }, part)).toBe('inside');
        const order = await page.locator('#m-inventory button').evaluateAll(buttons => buttons.map(button => button.id).filter(id => id && !id.includes('-chip-')));   // the chips are one tab stop of their own
        expect(order).toEqual(['inv-pull', 'inv-search-open', 'inv-search-clear', 'inv-no', 'inv-buy', 'inv-back']);   // the arrow shows upright only, the X of the search while it has text
        await page.locator('#inv-no').focus();
        await page.locator('#inv-no').press('Enter');
        await expect(page.locator('#inv-foot')).toBeHidden();
        await expect(initiator).toBeFocused();
        await initiator.press('Enter');
        await page.locator('#inv-buy').focus();
        await page.locator('#inv-buy').press('Enter');
        await expect(page.locator('#inv-foot')).toBeHidden();
        await expect(initiator).toBeFocused();
        await back.focus();
        await back.press('Enter');
        await expect(page.locator('#m-playbig')).toBeVisible();
      });
    }
  });
}

for (const [width, height] of [[393, 851], [844, 390]]) {
  test(`touch wardrobe controls ${width}x${height} @mobile`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedPage(page, { preset: ballShopPreset });
    await page.goto('/dist/index.html');
    await settleHome(page);
    await page.locator('#m-inv1').tap();
    const category = page.locator('[data-chip="ball"]');
    await category.scrollIntoViewIfNeeded();
    await category.tap();
    await expect(category).toHaveAttribute('aria-selected', 'true');
    const tile = page.locator('.inv-tile.locked .inv-main').last(); // unowned seasonal items are not listed (#1236)
    const part = await tile.getAttribute('data-part');
    await tile.tap();
    const origin = page.locator(`.inv-main[data-part="${part}"]`);
    await expect(origin).toBeFocused();
    await expect(page.locator('#inv-buybar')).toBeVisible();
    await expect(page.locator('#inv-buy')).toBeEnabled();
    await page.locator('#inv-no').tap();
    await expect(page.locator('#inv-foot')).toBeHidden();
    await expect(origin).toBeFocused();
    await expect(origin.locator('..')).toHaveClass(/locked/);
    await page.locator('#inv-back').tap();
    await expect(page.locator('#m-inventory')).toBeHidden();
    await expect(page.locator('#m-playbig')).toBeVisible();
  });
}

test('arrow navigation keeps tile focus after Enter and No @desktop', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerGold) });
  await page.goto('/dist/index.html');
  await settleHome(page);
  await page.locator('#m-inv1').click();
  await page.locator('[data-chip="ball"]').click();
  const part = await page.locator('.inv-tile.locked .inv-main').first().getAttribute('data-part');
  const tile = page.locator(`.inv-main[data-part="${part}"]`);
  await tile.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#menu')).toHaveClass(/kb/);
  await tile.focus();
  await tile.press('Enter');
  await expect(page.locator('#inv-buybar')).toBeVisible();
  // The menu refocus callback runs 30ms after Enter; check the settled focus.
  await page.waitForTimeout(80);   // negative, real wait: nothing observable marks the 30 ms timer as done; focus must stay on the tile
  await expect(tile).toBeFocused();
  await page.locator('#inv-no').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#inv-foot')).toBeHidden();
  await page.waitForTimeout(80);   // negative, real wait for the same 30 ms refocus timer
  await expect(tile).toBeFocused();
});

// #1945: on an iPhone (Chrome for iOS, WebKit) a tapped category chip sometimes turned invisible. Not reproduced in emulation;
// the likely cause is the tapped chip node being replaced by an innerHTML rebuild during the tap. Each tap keeps the row's nodes,
// and the selected chip's fill contrasts with the panel behind the row and its label with the fill.
test('a tapped wardrobe category chip keeps its node and its selected look @mobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // This test must tap Sets too: use the complete-set fixture without changing shared wardrobe presets (#1976).
  await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerWardrobeSets), clock: new Date('2026-12-01T12:00:00Z') });
  await page.goto('/dist/index.html');
  await settleHome(page);
  await page.locator('#m-inv1').tap();
  // One row holds every category (#2934); winter runs, so Seasons is one of the twelve.
  for (const [row, count] of [['#inv-cats', 12]] as const) {
    const chips = page.locator(`${row} [data-chip]`);
    await expect(chips).toHaveCount(count);
    await chips.evaluateAll(nodes => { (window as unknown as { chipNodes: Element[] }).chipNodes = nodes; });
    const ids = await chips.evaluateAll(nodes => nodes.map(n => (n as HTMLElement).dataset.chip!));
    expect(ids).toContain('sets');
    for (const id of [...ids.slice(1), ids[0]!]) {
      const chip = page.locator(`${row} [data-chip="${id}"]`);
      await chip.scrollIntoViewIfNeeded();
      await chip.tap();
      await expect(chip).toHaveAttribute('aria-selected', 'true');
      const look = await chip.evaluate(el => {
        const rgb = (c: string) => c.match(/[\d.]+/g)!.slice(0, 3).map(Number);
        const lum = (c: string) => { const [r, g, b] = rgb(c).map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
        const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
        let host = el.parentElement!;   // the row is transparent: the panel behind it paints the background
        while (getComputedStyle(host).backgroundColor === 'rgba(0, 0, 0, 0)') host = host.parentElement!;
        const style = getComputedStyle(el), box = el.getBoundingClientRect();
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return {
          kept: (window as unknown as { chipNodes: Element[] }).chipNodes.includes(el),
          fill: ratio(style.backgroundColor, getComputedStyle(host).backgroundColor), label: ratio(style.color, style.backgroundColor),
          opacity: Number(style.opacity), onTop: !!top && el.contains(top),
        };
      });
      expect(look, id).toEqual({ kept: true, fill: expect.any(Number), label: expect.any(Number), opacity: 1, onTop: true });
      expect(look.fill, `${id} fill against the panel`).toBeGreaterThanOrEqual(3);
      expect(look.label, `${id} label against the fill`).toBeGreaterThanOrEqual(3);
      await expect(page.locator(`${row} .chip.on`)).toHaveCount(1);
    }
  }
});
