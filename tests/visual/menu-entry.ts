import { expect, type Page } from '@playwright/test';

/** First-time flows acknowledge the real device offer before exercising the menu underneath it. */
export async function dismissFullscreenOffer(page: Page): Promise<void> {
  const offer = page.locator('#fullscreen-offer[open]');
  if (await offer.isVisible()) await page.locator('#fullscreen-decline').click();
}

/**
 * Opens the play screen from the freshly loaded main menu. The menu can look ready while `#boot-loading` is still attached, and a late
 * language/account render replaces the pressed text node, which makes WebKit drop the click. So wait for the boot to finish first (`#boot-loading` marked done or gone), then
 * check the play screen really opened. Use right after `goto`; later clicks on `#m-playbig` need no helper.
 * The home nav also flies in (160 ms delay, 500 ms slide from 60 px right). A press during the slide lands on the play label and the release
 * over `#menu` under load, so WebKit and Chromium send the click to `#menu` (#1301, #1313): wait until that entrance has finished too.
 * The home screen must show first: a hidden nav has no animations, so the wait would pass before the entrance starts (e.g. right after onboarding).
 */
export async function openPlay(page: Page): Promise<void> {
  // `.done` is set synchronously when the boot ends; the element itself leaves 250 ms later on a timer that specs with frozen timers never run.
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await dismissFullscreenOffer(page);
  const play = page.locator('#m-playbig');
  await expect.poll(() => play.evaluate(el => el.closest('.fly')!.getAnimations().every(a => a.playState === 'finished'))).toBe(true);
  await play.click();
  await expect(page.locator('#m-sub')).toBeVisible();
}
