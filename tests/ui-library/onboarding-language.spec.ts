// Chromium checks native select geometry and translation; the game onboarding and touch-area specs also cover WebKit.
import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

for (const size of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
  for (const state of ['start', 'default', 'login', 'mail-sent']) {
    test(`one globe language dropdown clears the ${state} card at ${size.width}x${size.height} (#2318)`, async ({ page }) => {
      await page.setViewportSize(size);
      await openVerifiedFrame(page, 'onboarding', state);
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
      const language = page.locator('#ob-lang');
      await expect(language).toBeVisible();
      await expect(language).toHaveAccessibleName('Sprache');
      await expect(page.locator('#ob-start select, #ob-profile #ob-lang')).toHaveCount(0);
      await expect(page.locator('.ob-language svg')).toBeVisible();
      await expect(page.locator('.ob-language label')).toHaveCount(0);
      const box = (await language.boundingBox())!, card = (await page.locator('#cardwrap').boundingBox())!;
      console.log(`LANGUAGE ${state} ${size.width}x${size.height} height=${box.height} cardGap=${card.y - box.y - box.height}`);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      expect(box.y + box.height).toBeLessThanOrEqual(card.y);
      await language.focus();
      await expect(language).toBeFocused();
      if (state === 'default') await page.locator('#ob-name').fill('Ada draft');
      if (state === 'login') await page.locator('#ob-email').fill('ada@example.com');
      if (state === 'mail-sent') await page.locator('#ob-code').fill('123');
      await language.selectOption('en');
      await expect(language).toHaveAccessibleName('Language');
      await expect(language.locator('option:checked')).toHaveText('English');
      if (state === 'default') await expect(page.locator('#ob-name')).toHaveValue('Ada draft');
      if (state === 'login') await expect(page.locator('#ob-email')).toHaveValue('ada@example.com');
      if (state === 'mail-sent') {
        await expect(page.locator('#ob-code')).toHaveValue('123');
        await expect(page.locator('#ob-mail-text')).toContainText('a@b.test');
      }
    });
  }
}
