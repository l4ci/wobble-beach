import { expect, type Page } from '@playwright/test';

/**
 * First-time flows acknowledge the real device offer before exercising the menu underneath it.
 * The offer opens with the start menu, so wait for that menu first: the boot is done (`.done` is set synchronously when it ends; the
 * element itself leaves later on a timer that specs with frozen timers never run) and `#m-step1` is shown. Without this wait the helper
 * can read the offer state before the offer exists and return, and the offer then opens over the next click (#2456, #2459).
 * A caller that may stand on a screen that covers the start menu (an open card, restored from history) passes `menuMayBeCovered`:
 * a hidden menu then reads as "no offer to wait for" and the helper returns once the offer is closed.
 */
export async function dismissFullscreenOffer(page: Page, { menuMayBeCovered = false } = {}): Promise<void> {
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
  if (!menuMayBeCovered) await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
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
