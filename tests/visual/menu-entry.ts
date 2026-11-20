import { expect, type Page } from '@playwright/test';

/**
 * Opens the play screen from the freshly loaded main menu. The menu can look ready while `#boot-loading` is still attached, and a late
 * language/account render replaces the pressed text node, which makes WebKit drop the click. So wait for the boot to finish first (`#boot-loading` marked done or gone), then
 * check the play screen really opened. Use right after `goto`; later clicks on `#m-playbig` need no helper.
 */
export async function openPlay(page: Page): Promise<void> {
  // `.done` is set synchronously when the boot ends; the element itself leaves 250 ms later on a timer that specs with frozen timers never run.
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
  await page.locator('#m-playbig').click();
  await expect(page.locator('#m-sub')).toBeVisible();
}
