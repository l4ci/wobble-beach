import { EVENT_CONTROL } from './play-panel';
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
  await page.locator('#p-main').click();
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

/** Opens the weekly event as a player with one finished match: on a desktop only the signpost of such a player names the event (#3083). */
export async function openWeeklyEvent(page: Page): Promise<void> {
  await page.evaluate(() => { const s = window.__wbDebug!.session(); s.stats[s.profile!.id]!.games ||= 1; });
  await page.click(EVENT_CONTROL);
}
