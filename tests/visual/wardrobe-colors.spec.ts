import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';

const BLUE = [47, 140, 255], RED = [230, 57, 70], PINK = [255, 79, 163];

async function canvasHasColor(page: Page, rgb: readonly number[]): Promise<boolean> {
  return page.locator('#c').evaluate((element, rgb) => {
    const canvas = element as HTMLCanvasElement;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === rgb[0] && pixels[i + 1] === rgb[1] && pixels[i + 2] === rgb[2]) count++;
    }
    return count > 20;
  }, rgb);
}

/*
 * Browser projects (playwright.config.ts): every test carries @desktop or @mobile, so it runs on the
 * desktop and webkit projects (1280x800) or the mobile and webkit-mobile projects (393x851).
 * Both sizes are needed because the wardrobe has a separate compact layout on mobile (#268) whose
 * 31 swatches must not clip; the webkit twins check the same layout in Safari's engine.
 */
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities') ?? '[]')[0]);

for (const locale of ['de-DE', 'en-US']) {
  test.describe(`wardrobe colours ${locale}`, () => {
    test.use({ locale });
    for (const [width, height, mobile] of [[1280, 800, false], [393, 851, true]] as const) {
      const tag = mobile ? '@mobile' : '@desktop';

      async function open(page: Page, gold: number) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.addInitScript(({ preset, gold, lang }) => {
          for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
          // The unversioned preset profile migrates on load: five free colours plus its own Blau.
          const profiles = JSON.parse(localStorage.getItem('bv.profiles')!);
          profiles[0].stats = { gold, goldEarned: gold };
          localStorage.setItem('bv.profiles', JSON.stringify(profiles));
          const settings = JSON.parse(localStorage.getItem('bv.settings')!);
          settings.lang = lang;
          localStorage.setItem('bv.settings', JSON.stringify(settings));
        }, { preset: PRESETS.playerGold, gold, lang: locale === 'de-DE' ? 'de' : 'en' });
        await page.goto('/dist/index.html');
        await expect(page.locator('#m-inv1')).toBeVisible();
      }
      const act = async (page: Page, selector: string) => {
        const button = page.locator(selector); await button.scrollIntoViewIfNeeded();
        if (mobile) await button.tap(); else await button.click();
      };
      const openColours = async (page: Page) => { await act(page, '#m-inv1'); await act(page, '[data-cat="color"]'); };
      const tile = (page: Page, name: string) => page.locator(`.inv-main[data-part="${name}"]`);

      test(`${width}x${height} colour category: 31 swatches, no scrolling ${tag}`, async ({ page }) => {
        await open(page, 130);
        await act(page, '#m-inv1');
        await expect(page.locator('.inv-cat')).toHaveCount(9);
        const cats = page.locator('#inv-cats');
        expect(await cats.evaluate(el => el.scrollWidth <= el.clientWidth || getComputedStyle(el).overflowX === 'auto')).toBe(true);
        for (const cat of await page.locator('.inv-cat').all()) {
          expect(await cat.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        }
        await act(page, '[data-cat="color"]');
        await expect(page.locator('#inv-grid .inv-main')).toHaveCount(31);   // Random + 30 colours, including Snowman (#1045)
        await expect(page.locator('#inv-grid .inv-color')).toHaveCount(31);
        await expect(page.locator('#inv-grid .inv-lock')).toHaveCount(25);
        await expect(tile(page, 'Blau')).toHaveAttribute('aria-pressed', 'true');
        await expect(tile(page, 'Rot')).toHaveAttribute('aria-pressed', 'false');
        // Compact swatch grid (#565): no per-swatch label, whole palette visible without scrolling.
        await expect(page.locator('#inv-grid .inv-main b')).toHaveCount(0);
        const boxes = await page.locator('#inv-grid .inv-main').evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: r.bottom, w: r.width, h: r.height, label: el.getAttribute('aria-label') }; }));
        const perRow = new Map<number, number>();
        for (const b of boxes) perRow.set(b.top, (perRow.get(b.top) ?? 0) + 1);
        expect(Math.max(...perRow.values())).toBeGreaterThanOrEqual(mobile ? 5 : 4);
        for (const b of boxes) { expect(b.w).toBeGreaterThanOrEqual(32); expect(b.h).toBeGreaterThanOrEqual(32); expect(b.label).toMatch(/\S, \S/); expect(b.bottom).toBeLessThanOrEqual(height); }
        // The painted circle fills the 32px box: the lock and the worn ring are drawn around it, not out of it (#1114).
        const circles = await page.locator('#inv-grid .inv-main').evaluateAll(els => els.map(el => { const c = el.querySelector('.inv-color')!.getBoundingClientRect(), r = el.getBoundingClientRect(); return { circle: c.width, box: r.width }; }));
        for (const c of circles) { expect(c.circle).toBeGreaterThanOrEqual(32); expect(c.circle).toBeCloseTo(c.box, 0); }
        expect(await page.locator('#inv-grid').evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth)).toBe(true);
        // Name and price show for the focused swatch only.
        await tile(page, 'Pink').focus();
        await expect(page.locator('#inv-caption')).toContainText('Pink');
        await expect(page.locator('#inv-caption')).toContainText('75');
      });

      test(`${width}x${height} owned colour equips immediately and survives reload ${tag}`, async ({ page }) => {
        await open(page, 130);
        const pillBefore = await page.locator('#m-profile1 i').evaluate(el => getComputedStyle(el).backgroundColor);
        await openColours(page);
        expect((await stored(page)).color).toBe('Blau');
        if (mobile) await tile(page, 'Rot').tap();
        else { await tile(page, 'Rot').focus(); await page.keyboard.press('Enter'); }
        await expect(page.locator('#inv-buybar')).toBeHidden();
        await expect(tile(page, 'Rot')).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => (await stored(page)).color).toBe('Rot');
        await expect.poll(() => canvasHasColor(page, RED)).toBe(true);
        await expect(page.locator('#inv-gold')).toHaveText('130');
        await act(page, '#inv-back');
        expect(await page.locator('#m-profile1 i').evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(pillBefore);
        await page.reload();
        await openColours(page);
        await expect(tile(page, 'Rot')).toHaveAttribute('aria-pressed', 'true');
        expect((await stored(page)).color).toBe('Rot');
      });

      test(`${width}x${height} locked colour previews on the figure only and No restores it ${tag}`, async ({ page }) => {
        await open(page, 130);
        await openColours(page);
        const before = await page.evaluate(() => localStorage.getItem('bv.identities'));
        await expect.poll(() => canvasHasColor(page, BLUE)).toBe(true);
        await act(page, '.inv-main[data-part="Pink"]');
        await expect(page.locator('#inv-buybar')).toBeVisible();
        await expect(page.locator('#inv-buy-price')).toContainText('75');
        await expect(page.locator('#inv-buy')).toBeEnabled();
        await expect.poll(() => canvasHasColor(page, PINK)).toBe(true);
        expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
        await expect(page.locator('#inv-gold')).toHaveText('130');
        await act(page, '#inv-no');
        await expect(page.locator('#inv-buybar')).toBeHidden();
        await expect.poll(() => canvasHasColor(page, BLUE)).toBe(true);
        await expect(tile(page, 'Blau')).toHaveAttribute('aria-pressed', 'true');
        await expect(tile(page, 'Pink')).toBeFocused();
        // Leaving the category also drops the preview.
        await act(page, '.inv-main[data-part="Pink"]');
        await expect.poll(() => canvasHasColor(page, PINK)).toBe(true);
        await act(page, '[data-cat="hair"]');
        await expect(page.locator('#inv-buybar')).toBeHidden();
        await expect.poll(() => canvasHasColor(page, BLUE)).toBe(true);
        expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
      });

      test(`${width}x${height} buying with exactly enough gold owns and equips the colour ${tag}`, async ({ page }) => {
        await open(page, 75);
        await openColours(page);
        await act(page, '.inv-main[data-part="Pink"]');
        await expect(page.locator('#inv-buy')).toBeEnabled();
        await act(page, '#inv-buy');
        await expect(page.locator('#inv-buybar')).toBeHidden();
        await expect(page.locator('#inv-gold')).toHaveText('0');
        await expect(tile(page, 'Pink')).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => (await stored(page)).color).toBe('Pink');
        await page.reload();
        // The reload restores the open wardrobe from the URL, so only the category needs selecting.
        await expect(page.locator('#m-inventory')).toBeVisible();
        await act(page, '[data-cat="color"]');
        await expect(page.locator('#inv-gold')).toHaveText('0');
        await expect(tile(page, 'Pink')).toHaveAttribute('aria-pressed', 'true');
        await expect(tile(page, 'Pink').locator('.inv-lock')).toHaveCount(0);
        expect(await stored(page)).toMatchObject({ color: 'Pink', inventory: expect.arrayContaining(['color:Pink']) });
        await expect.poll(() => canvasHasColor(page, PINK)).toBe(true);
      });

      test(`${width}x${height} buying without enough gold is refused and changes nothing ${tag}`, async ({ page }) => {
        await open(page, 74);
        await openColours(page);
        const before = await page.evaluate(() => localStorage.getItem('bv.identities'));
        await act(page, '.inv-main[data-part="Pink"]');
        await expect(page.locator('#inv-buybar')).toBeVisible();
        await expect(page.locator('#inv-buy')).toBeDisabled();
        await expect(page.locator('#inv-gold')).toHaveText('74');
        await act(page, '#inv-no');
        await expect(page.locator('#inv-gold')).toHaveText('74');
        await expect(tile(page, 'Blau')).toHaveAttribute('aria-pressed', 'true');
        await expect(tile(page, 'Pink').locator('.inv-lock')).toHaveCount(1);
        expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
        await expect.poll(() => canvasHasColor(page, BLUE)).toBe(true);
      });

      test(`${width}x${height} profile editor has no colour row ${tag}`, async ({ page }) => {
        await open(page, 130);
        await act(page, '#m-profile1');
        await expect(page.locator('#pf-name')).toBeVisible();
        await expect(page.locator('#pf-color')).toHaveCount(0);
      });
    }

  test(`onboarding offers exactly the five free colours ${locale}`, async ({ page }) => {
    await page.goto('/dist/index.html');
    await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
    await page.click('#ob-new');
    await expect(page.locator('#ob-color button')).toHaveCount(5);
    const titles = await page.locator('#ob-color button').evaluateAll(buttons => buttons.map(b => b.getAttribute('title')));
    expect(titles).toEqual(locale === 'de-DE' ? ['Orange', 'Blau', 'Grün', 'Gelb', 'Rot'] : ['Orange', 'Blue', 'Green', 'Yellow', 'Red']);
  });
});
}
