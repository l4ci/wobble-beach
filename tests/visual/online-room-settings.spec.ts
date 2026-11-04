import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

for (const lang of ['de', 'en'] as const) for (const format of [3, 5] as const) {
  test(`room mode stays above fields and preserves focus and Bo${format} drafts (${lang}) @desktop @mobile`, async ({ page }, info) => {
    await page.addInitScript(({ preset, lang }) => {
      for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      const settings = JSON.parse(localStorage.getItem('bv.settings') ?? '{}');
      localStorage.setItem('bv.settings', JSON.stringify({ ...settings, lang }));
    }, { preset: PRESETS.playerGold, lang });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    if (info.project.use.hasTouch) await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/dist/index.html');
    await page.locator('#m-step1 [data-i18n="menu.main.online"]').locator('..').click();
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
    await page.locator('#ol-sets').getByRole('button', { name: `Best of ${format}`, exact: true }).click();
    await selector.scrollIntoViewIfNeeded();
    const position = await selector.boundingBox();
    await custom.focus();
    await page.keyboard.press('Enter');
    await expect(custom).toBeFocused();
    await expect(page.locator('#ol-speed').locator('..')).toBeHidden();
    await expect(page.locator('#ol-sets').locator('..')).toBeHidden();
    await expect(custom).toHaveAttribute('aria-pressed', 'true');
    expect((await selector.boundingBox())!.y).toBeCloseTo(position!.y, 0);
    const notice = page.locator('#ol-rewards');
    await expect(notice).toHaveText(lang === 'de' ? 'Eigener Modus: derzeit keine XP oder Gold.' : 'Custom mode currently awards no XP or gold.');
    const points = page.locator('#ol-custom .row').nth(2);
    await points.locator('button').first().click();
    await standard.focus();
    await page.keyboard.press('Enter');
    await expect(standard).toBeFocused();
    await expect(page.locator('#ol-speed').locator('..')).toBeVisible();
    await expect(page.locator('#ol-sets').locator('..')).toBeVisible();
    await expect(notice).toBeHidden();
    await expect(page.locator('#ol-speed .on')).toHaveText(lang === 'de' ? '⚡ Turbo · bis 10' : '⚡ Turbo · to 10');
    await expect(page.locator('#ol-sets .on')).toHaveText(`Best of ${format}`);
    await custom.focus();
    await page.keyboard.press('Enter');
    await expect(points.locator('.on')).toHaveText(lang === 'de' ? 'bis 5' : 'to 5');
    for (const control of [selector, notice]) {
      await control.scrollIntoViewIfNeeded();
      const box = (await control.boundingBox())!;
      const viewport = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(await control.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  });
}
