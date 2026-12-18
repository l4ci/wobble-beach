import { expect, type Page } from '@playwright/test';
import { dismissFullscreenOffer } from './fullscreen-offer';

/**
 * The first PLAY after onboarding starts a match at once (#2160). Specs that need the play screen leave that match the way a
 * player would, through pause, and are back on the home screen with the fullscreen offer settled; later PLAY presses open
 * the play screen as before.
 */
export async function leaveFirstMatch(page: Page): Promise<void> {
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await page.locator('#menubtn').click();
  await page.locator('#p-main').click();   // Give up ends the match with a result (#2410); the board leads back to the menu
  await page.evaluate(() => window.__tick?.(2));   // the result board paints on the next frame
  await page.locator('#go-exit').click();
  // The give-up counts one game; its stats reach localStorage a moment later (saved under a Web Lock).
  await page.waitForFunction(() => { const id = (JSON.parse(localStorage.getItem('bv.identities') ?? '[]') as { id: string }[])[0]?.id; return !!id && (JSON.parse(localStorage.getItem(`bv.stats.${id}`) ?? '{}') as { games?: number }).games! >= 1; });
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await dismissDueFullscreenOffer(page);
}

/**
 * The fullscreen offer waits for a new player's first match (#2160), so it opens on the first home screen after that match,
 * or after a reload before it. It opens once that screen has settled, a moment after `dismissFullscreenOffer` may already
 * read the earlier `settled` state; wait for it briefly. It stays shut when an earlier visit already showed it.
 */
export async function dismissDueFullscreenOffer(page: Page): Promise<void> {
  await page.locator('#fullscreen-offer[open]').waitFor({ timeout: 3000 }).catch(() => {});
  await dismissFullscreenOffer(page);
}

/** Presses PLAY on the home screen of a freshly onboarded player and leaves the match it starts. */
export async function playFirstMatch(page: Page): Promise<void> {
  await page.locator('#m-playbig').click();
  await leaveFirstMatch(page);
}
