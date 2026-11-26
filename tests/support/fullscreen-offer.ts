import { expect, type Page } from '@playwright/test';

/** First-time flows acknowledge the real device offer before exercising the menu underneath it. */
export async function dismissFullscreenOffer(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => {
    if (document.getElementById('m-step1')?.hidden) return 'inactive';
    return document.getElementById('fullscreen-offer')?.dataset.offerState ?? 'pending';
  })).toMatch(/^(open|settled|inactive)$/);
  // Decide and decline in one browser turn: navigation may have closed the modal after the state check.
  await page.evaluate(() => {
    const offer = document.querySelector<HTMLDialogElement>('#fullscreen-offer');
    if (offer?.open) offer.querySelector<HTMLButtonElement>('#fullscreen-decline')!.click();
  });
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
}

