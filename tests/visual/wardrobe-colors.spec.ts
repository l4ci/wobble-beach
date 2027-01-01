import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { expect, test, type Page } from '../support/test';
import { PRESETS, unlockedWardrobe } from './presets';
import { editProfiles } from './seed-save';
import { BOOT_TIMEOUT_MS, expectBooted } from './wait-for-state';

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
 * 43 swatches must not clip; the webkit twins check the same layout in Safari's engine.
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
        const preset = editProfiles(unlockedWardrobe(PRESETS.playerGold), p => ({ ...p, stats: { ...(p.stats as object), gold, goldEarned: gold } }));
        await seedPage(page, { preset, clock: new Date('2026-12-01T12:00:00Z') }, ({ lang }) => {
          const settings = JSON.parse(localStorage.getItem('bv.settings')!);
          settings.lang = lang;
          localStorage.setItem('bv.settings', JSON.stringify(settings));
        }, { lang: locale === 'de-DE' ? 'de' : 'en' });
        await page.goto('/dist/index.html');
        await expect(page.locator('#m-inv1')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
        await settleHome(page);
      }
      const act = async (page: Page, selector: string) => {
        const button = page.locator(selector); await button.scrollIntoViewIfNeeded();
        if (mobile) await button.tap(); else await button.click();
      };
      const openColours = async (page: Page) => { await act(page, '#m-inv1'); await act(page, '[data-chip="color"]'); };
      const tile = (page: Page, name: string) => page.locator(`.inv-main[data-part="${name}"]`);

      test(`${width}x${height} colour category: 43 tiles with Zufall first, the grid scrolls ${tag}`, async ({ page }) => {
        await open(page, 130);
        await act(page, '#m-inv1');
        // #2934: one list holds every category, Seasons for the running winter included.
        await expect(page.locator('#inv-cats .chip')).toHaveCount(12);
        await expect(page.locator('#inv-subcats .chip')).toHaveCount(0);
        await expect(page.locator('#inv-cats [data-chip="sets"]')).toHaveCount(1);
        expect(await page.locator('#inv-cats').evaluate(el => { const css = getComputedStyle(el); return (el.scrollWidth <= el.clientWidth || css.overflowX === 'auto') && (el.scrollHeight <= el.clientHeight || css.overflowY === 'auto'); }), 'every category can be reached').toBe(true);
        await act(page, '[data-chip="color"]');
        await expect(page.locator('#inv-grid .inv-main')).toHaveCount(43);   // Random + 29 colours + 13 permanent pattern skins; seasonal colours are hidden until owned (#1045, #1236, #1273)
        await expect(page.locator('#inv-grid .inv-color')).toHaveCount(43);
        await expect(page.locator('#inv-grid .inv-lock')).toHaveCount(37);
        await expect(page.locator('#inv-grid .inv-main').first()).toHaveAttribute('data-part', 'random');
        await expect(page.locator('#inv-grid .inv-main').first().locator('b')).toHaveText(locale === 'de-DE' ? 'Zufall' : 'Random');
        await expect(tile(page, 'Blau')).toHaveAttribute('aria-pressed', 'true');
        await expect(tile(page, 'Rot')).toHaveAttribute('aria-pressed', 'false');
        // Tiles like every other category (#1122): each carries its name, a 44px target and a painted disc.
        await expect(page.locator('#inv-grid .inv-main b')).toHaveCount(43);
        const boxes = await page.locator('#inv-grid .inv-main').evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, disc: el.querySelector('.inv-color')!.getBoundingClientRect().width }; }));
        for (const b of boxes) { expect(b.w).toBeGreaterThanOrEqual(44); expect(b.h).toBeGreaterThanOrEqual(44); expect(b.disc).toBeGreaterThanOrEqual(44); }
        // The grid keeps its height and scrolls inside; it never overflows sideways.
        expect(await page.locator('#inv-grid').evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true);
      });

      test(`${width}x${height} owned colour equips immediately and survives reload ${tag}`, async ({ page }) => {
        await open(page, 130);
        const pillBefore = await page.locator('#m-profile1 i').evaluate(el => getComputedStyle(el).backgroundColor);
        await openColours(page);
        expect((await stored(page)).color).toBe('Blau');
        if (mobile) await tile(page, 'Rot').tap();
        else { await tile(page, 'Rot').focus(); await page.keyboard.press('Enter'); }
        // Selecting an owned colour only previews it (#1237): the saved colour stays until Equip.
        await expect(page.locator('#inv-buy')).toHaveText(/Anlegen|Equip/);
        expect((await stored(page)).color).toBe('Blau');
        if (mobile) await page.locator('#inv-buy').tap(); else await page.locator('#inv-buy').click();
        await expect(page.locator('#inv-foot')).toHaveClass(/\bidle\b/);
        await expect(tile(page, 'Rot')).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => (await stored(page)).color).toBe('Rot');
        await expect.poll(() => canvasHasColor(page, RED)).toBe(true);
        await expect(page.locator('#inv-gold')).toHaveText('130');
        await act(page, '#inv-back');
        expect(await page.locator('#m-profile1 i').evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(pillBefore);
        await page.reload();
        await settleHome(page);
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
        await expect(page.locator('#inv-buy')).toContainText('120');
        await expect(page.locator('#inv-buy')).toBeEnabled();
        await expect.poll(() => canvasHasColor(page, PINK)).toBe(true);
        expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
        await expect(page.locator('#inv-gold')).toHaveText('130');
        await act(page, '#inv-no');
        await expect(page.locator('#inv-foot')).toHaveClass(/\bidle\b/);
        await expect.poll(() => canvasHasColor(page, BLUE)).toBe(true);
        await expect(tile(page, 'Blau')).toHaveAttribute('aria-pressed', 'true');
        await expect(tile(page, 'Pink')).toBeFocused();
        // Leaving the category also drops the preview.
        await act(page, '.inv-main[data-part="Pink"]');
        await expect.poll(() => canvasHasColor(page, PINK)).toBe(true);
        await act(page, '[data-chip="hair"]');
        await expect(page.locator('#inv-foot')).toHaveClass(/\bidle\b/);
        await expect.poll(() => canvasHasColor(page, BLUE)).toBe(true);
        expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
      });

      test(`${width}x${height} buying with exactly enough gold owns and equips the colour ${tag}`, async ({ page }) => {
        await open(page, 120);
        await openColours(page);
        await act(page, '.inv-main[data-part="Pink"]');
        await expect(page.locator('#inv-buy')).toBeEnabled();
        await act(page, '#inv-buy');
        await expect(page.locator('#inv-foot')).toHaveClass(/\bidle\b/);
        await expect(page.locator('#inv-gold')).toHaveText('0');
        await expect(tile(page, 'Pink')).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => (await stored(page)).color).toBe('Pink');
        await page.reload();
        // The reload restores the open wardrobe from the URL, so only the category needs selecting.
        await expect(page.locator('#m-inventory')).toBeVisible();
        await act(page, '[data-chip="color"]');
        await expect(page.locator('#inv-gold')).toHaveText('0');
        await expect(tile(page, 'Pink')).toHaveAttribute('aria-pressed', 'true');
        await expect(tile(page, 'Pink').locator('.inv-lock')).toHaveCount(0);
        expect(await stored(page)).toMatchObject({ color: 'Pink', inventory: expect.arrayContaining(['color:Pink']) });
        await expect.poll(() => canvasHasColor(page, PINK)).toBe(true);
      });

      test(`${width}x${height} buying without enough gold is refused and changes nothing ${tag}`, async ({ page }) => {
        await open(page, 119);
        await openColours(page);
        const before = await page.evaluate(() => localStorage.getItem('bv.identities'));
        await act(page, '.inv-main[data-part="Pink"]');
        await expect(page.locator('#inv-buybar')).toBeVisible();
        await expect(page.locator('#inv-buy')).toBeDisabled();
        await expect(page.locator('#inv-gold')).toHaveText('119');
        await act(page, '#inv-no');
        await expect(page.locator('#inv-gold')).toHaveText('119');
        await expect(tile(page, 'Blau')).toHaveAttribute('aria-pressed', 'true');
        await expect(tile(page, 'Pink').locator('.inv-lock')).toHaveCount(1);
        expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
        await expect.poll(() => canvasHasColor(page, BLUE)).toBe(true);
      });

      test(`${width}x${height} profile editor has no colour row ${tag}`, async ({ page }) => {
        await open(page, 130);
        await act(page, '#m-profile1'); await act(page, '#pm-me'); await act(page, '#me-edit');
        await expect(page.locator('#pf-name')).toBeVisible();
        await expect(page.locator('#pf-color')).toHaveCount(0);
      });
    }

  test(`onboarding offers exactly the five free colours ${locale}`, async ({ page }) => {
    await page.goto('/dist/index.html');
    await expectBooted(page, '#m-onboard');
    await page.click('#ob-new');
    await expect(page.locator('#ob-color button')).toHaveCount(5);
    const titles = await page.locator('#ob-color button').evaluateAll(buttons => buttons.map(b => b.getAttribute('title')));
    expect(titles).toEqual(locale === 'de-DE' ? ['Rot', 'Blau', 'Grün', 'Gelb', 'Orange'] : ['Red', 'Blue', 'Green', 'Yellow', 'Orange']);
  });
});
}

test('390x844 saved mode Bot vs Bot: the figure keeps the equipped colour (#2965) @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerGold), clock: new Date('2026-12-01T12:00:00Z') }, () => {
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings')!), mode: 'bots' }));
  });
  /** The colour on the canvas once the frames after the last action are drawn: a frame of the preview must not count. */
  const shows = async (rgb: readonly number[]) => {
    await page.evaluate(() => new Promise<void>(done => { let n = 10; const next = (): void => { if (n--) requestAnimationFrame(next); else done(); }; next(); }));
    return canvasHasColor(page, rgb);
  };
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-inv1')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  await settleHome(page);
  expect(await shows(BLUE)).toBe(true);
  await page.locator('#m-inv1').tap();
  await page.locator('[data-chip="color"]').tap();
  await page.locator('.inv-main[data-part="Rot"]').tap();
  await page.locator('#inv-buy').tap();
  await expect(page.locator('#inv-foot')).toHaveClass(/\bidle\b/);
  await expect.poll(async () => (await stored(page)).color).toBe('Rot');
  expect(await shows(RED)).toBe(true);
  await page.locator('#inv-back').tap();
  await settleHome(page);
  expect(await shows(RED)).toBe(true);
  await page.reload();
  await expect(page.locator('#m-inv1')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  await settleHome(page);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).mode)).toBe('bots');
  expect(await shows(RED)).toBe(true);
});
