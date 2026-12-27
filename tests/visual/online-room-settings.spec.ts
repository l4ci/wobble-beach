import { seedPage } from './boot-page';
import { pickSetupInput, settleHome } from './menu-entry';
import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

for (const lang of ['de', 'en'] as const) for (const format of [3, 5] as const) {
  test(`room mode stays above fields and preserves focus and Bo${format} drafts (${lang}) @desktop @mobile`, async ({ page }, info) => {
    await seedPage(page, { preset: PRESETS.playerGold }, ({ lang }) => {
      const settings = JSON.parse(localStorage.getItem('bv.settings') ?? '{}');
      localStorage.setItem('bv.settings', JSON.stringify({ ...settings, lang }));
    }, { lang });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    if (info.project.use.hasTouch) await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/dist/index.html');
    // The home Online chip opens the Play menu (#1426); the room settings live behind the Online card's Freund einladen.
    await settleHome(page);
    await page.locator('#m-step1 [data-quick="online"]').click();
    await page.locator('#oc-friend').click();
    await page.evaluate(() => document.fonts.ready);
    const selector = page.locator('#ol-rules');
    const standard = selector.locator('button').first(), custom = selector.locator('button').last();
    await selector.scrollIntoViewIfNeeded();
    const order = await page.locator('#ol-create-card').evaluate(card => {
      const heading = card.querySelector('.label')!, mode = card.querySelector('#ol-rules')!, speed = card.querySelector('#ol-speed')!;
      return { afterHeading: !!(heading.compareDocumentPosition(mode) & Node.DOCUMENT_POSITION_FOLLOWING), beforeSpeed: !!(mode.compareDocumentPosition(speed) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    expect(order).toEqual({ afterHeading: true, beforeSpeed: true });
    await page.locator('#ol-speed button').last().click();
    await pickSetupInput(page.locator('#ol-sets'), new RegExp(`^Best of ${format}$`));
    await selector.scrollIntoViewIfNeeded();
    const position = (await selector.boundingBox())!.y - (await page.locator('#ol-create-card').boundingBox())!.y;
    await custom.focus();
    await page.keyboard.press('Enter');
    await expect(custom).toBeFocused();
    await expect(page.locator('#ol-speed').locator('..')).toBeHidden();
    await expect(page.locator('#ol-sets').locator('..')).toBeHidden();
    await expect(custom).toHaveAttribute('aria-pressed', 'true');
    // #2895: the game asks who may watch, and friends may unless the host says no.
    await expect(page.locator('#ol-watch')).toBeVisible();
    await expect(page.locator('#ol-spectators button').first()).toHaveClass(/\bon\b/);
    // The shared board recentres when its content grows; the mode row keeps its position inside the create card.
    expect((await selector.boundingBox())!.y - (await page.locator('#ol-create-card').boundingBox())!.y).toBeCloseTo(position, 0);
    await expect(page.locator('#ol-rewards')).toHaveCount(0);
    const points = page.locator('#ol-custom .row').nth(2);
    await pickSetupInput(points, /^(bis|to) 5$/);
    await standard.focus();
    await page.keyboard.press('Enter');
    await expect(standard).toBeFocused();
    await expect(page.locator('#ol-speed').locator('..')).toBeVisible();
    await expect(page.locator('#ol-sets').locator('..')).toBeVisible();
    const turbo = page.locator('#ol-speed .on');
    await expect(turbo).toHaveText(lang === 'de' ? 'Turbo · bis 10' : 'Turbo · to 10');
    await expect(turbo.locator('[data-icon="achievement:bolt"] svg')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#ol-sets .dd-val')).toHaveText(`Best of ${format}`);
    await custom.focus();
    await page.keyboard.press('Enter');
    await expect(points.locator('.dd-val')).toHaveText(lang === 'de' ? 'bis 5' : 'to 5');
    for (const control of [selector]) {
      await control.scrollIntoViewIfNeeded();
      const box = (await control.boundingBox())!;
      const viewport = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(await control.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  });
}
