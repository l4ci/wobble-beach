import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS, unlockedWardrobe } from './presets';
import { finishAnimations } from './scenarios';
import { BOOT_TIMEOUT_MS, waitForBuildBoot } from './wait-for-state';

/** The side panel: upright (#2934) a tap beside the sheet does not close it (wardrobe-upright.spec.ts), so a phone is held sideways here. */
async function boot(page: Page): Promise<void> {
  const { width, height } = page.viewportSize()!;
  if (height > width) await page.setViewportSize({ width: height, height: width });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerGold), clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, BOOT_TIMEOUT_MS);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await finishAnimations(page);
  await page.evaluate(() => window.__tick(5));
}

async function open(page: Page, touch: boolean): Promise<void> {
  if (touch) await page.locator('#m-inv1').tap(); else await page.locator('#m-inv1').click();
  await finishAnimations(page);
  await page.evaluate(() => new Promise<void>(resolve => {
    const observer = new ResizeObserver(() => { observer.disconnect(); resolve(); });
    observer.observe(document.querySelector('#cardwrap')!);
  }));
  await page.evaluate(() => window.__tick(25));
}

for (const touch of [false, true]) {
  const tag = touch ? '@mobile' : '@desktop';
  test(`outside ${touch ? 'tap' : 'click'} preserves Back history ${tag}`, async ({ page, context }) => {
    const reference = await context.newPage();
    try {
      await boot(reference);
      await open(reference, touch);
      await expect(reference).toHaveURL(/#\/inventory$/);
      if (touch) await reference.locator('#inv-back').tap(); else await reference.locator('#inv-back').click();
      await expect(reference.locator('#m-inventory')).toBeHidden();
      const backLength = await reference.evaluate(() => history.length);
      await reference.goBack();
      await expect(reference.locator('#m-inventory')).toBeHidden();
      const previousUrl = reference.url();

      await boot(page);
      await open(page, touch);
      await expect(page).toHaveURL(/#\/inventory$/);
      if (touch) await page.touchscreen.tap(10, 160); else await page.mouse.click(10, 160);
      await expect(page.locator('#m-inventory')).toBeHidden();
      expect(await page.evaluate(() => history.length), 'outside dismissal preserves the Back-button history length').toBe(backLength);
      await page.goBack();
      await expect(page).toHaveURL(previousUrl);
      await expect(page.locator('#m-inventory')).toBeHidden();
    } finally { await reference.close(); }
  });

  test(`outside ${touch ? 'tap' : 'click'} shares Back cleanup and camera return ${tag}`, async ({ page }, info) => {
    await boot(page);
    const act = async (selector: string) => { if (touch) await page.locator(selector).tap(); else await page.locator(selector).click(); };
    await open(page, touch);
    await act('#inv-back');
    await page.evaluate(() => window.__tick(25));
    const backUrl = page.url();
    const backView = await page.evaluate(() => window.__wbDebug!.sceneView());
    const saved = await page.evaluate(() => localStorage.getItem('bv.identities'));
    await open(page, touch);
    await act('[data-chip="ball"]');
    await act('.inv-main[data-part="ball:donut"]');
    await expect(page.locator('#inv-buybar')).toBeVisible();
    await expect(page.locator('#m-inventory')).toBeVisible();
    await page.screenshot({ path: info.outputPath('before-outside.png') });
    const beach = { x: 10, y: 160 };
    if (touch) await page.touchscreen.tap(beach.x, beach.y); else await page.mouse.click(beach.x, beach.y);
    await finishAnimations(page);
    await page.evaluate(() => window.__tick(25));
    await page.screenshot({ path: info.outputPath('after-outside.png') });
    await expect(page.locator('#m-inventory')).toBeHidden();
    await expect(page.locator('#m-playbig')).toBeVisible();
    await expect(page).toHaveURL(backUrl);
    expect(await page.evaluate(() => window.__wbDebug!.sceneView())).toEqual(backView);
    expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBe(saved);
    await open(page, touch);
    await expect(page.locator('#inv-foot')).toHaveClass(/\bidle\b/);
    // The preview is also gone when returning to its category.
    await act('[data-chip="ball"]');
    await expect(page.locator('#inv-foot')).toHaveClass(/\bidle\b/);
  });

  test(`figure ${touch ? 'tap' : 'click'} closes; drawer gestures keep it open ${tag}`, async ({ page }) => {
    await boot(page);
    await open(page, touch);
    const act = async (selector: string) => { if (touch) await page.locator(selector).tap(); else await page.locator(selector).click(); };
    // Category, item, variant, cancel, colour and buy actions remain in the drawer.
    await act('[data-chip="head-top"]');
    await act('.inv-main[data-part="cap"]');
    await expect(page.locator('#inv-vbar')).toBeVisible();
    if (touch) await page.locator('#inv-vbar .inv-sw[data-id="cap:rot"]').tap(); else await page.locator('#inv-vbar .inv-sw[data-id="cap:rot"]').click();
    await expect(page.locator('#m-inventory')).toBeVisible();
    await act('#inv-no');
    await expect(page.locator('#m-inventory')).toBeVisible();
    await act('[data-chip="color"]');
    await act('.inv-tile.locked .inv-main[data-part="Pink"]');
    await act('#inv-buy');
    await expect(page.locator('#m-inventory')).toBeVisible();
    const grid = (await page.locator('#inv-grid').boundingBox())!;
    const beach = { x: 10, y: 160 };
    // Native mouse drag: start inside, release outside. Touch has implicit capture;
    // send its full pointer sequence with the drawer as the captured target.
    if (!touch) {
      await page.mouse.move(grid.x + grid.width / 2, grid.y + grid.height / 2);
      await page.mouse.down();
      await page.mouse.move(beach.x, beach.y, { steps: 8 });
      await page.mouse.up();
    } else {
      await page.locator('#inv-grid').evaluate((el, beach) => {
        const b = el.getBoundingClientRect();
        const init = { bubbles: true, pointerId: 42, pointerType: 'touch', isPrimary: true, button: 0 };
        el.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 }));
        el.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX: beach.x, clientY: beach.y }));
        el.dispatchEvent(new PointerEvent('pointerup', { ...init, clientX: beach.x, clientY: beach.y }));
      }, beach);
    }
    await expect(page.locator('#m-inventory')).toBeVisible();
    // A drag that starts on the beach is not an outside tap either.
    await page.mouse.move(beach.x, beach.y); await page.mouse.down();
    await page.mouse.move(beach.x + 30, beach.y + 30); await page.mouse.up();
    await expect(page.locator('#m-inventory')).toBeVisible();
    // The purchase toast hangs over the top of the scene until it leaves (the figure sits there since #2607 removed the header above it).
    await page.evaluate(() => window.__tick(250));
    await expect(page.locator('#toast .toast-item')).toHaveCount(0);
    const figure = await page.evaluate(() => {
      const v = window.__wbDebug!.sceneView();
      return { x: 200 * v.s + v.ox, y: 430 * v.s + v.oy };
    });
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, figure)).toBe('c');
    if (touch) await page.touchscreen.tap(figure.x, figure.y); else await page.mouse.click(figure.x, figure.y);
    await expect(page.locator('#m-inventory')).toBeHidden();
  });
}
