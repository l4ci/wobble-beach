import type { Page } from '@playwright/test';

/** Picks a language in the settings dropdown (#c-lang). */
export async function pickLang(page: Page, name: string): Promise<void> {
  await page.click('#settings-tab-general'); // the language lives on the General tab
  await page.locator('#c-lang .dd-btn').click();
  await page.locator('#c-lang').getByRole('option', { name, exact: true }).click();
}
