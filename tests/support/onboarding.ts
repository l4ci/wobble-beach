import { expect, type Page } from '@playwright/test';
import { dismissFullscreenOffer } from './fullscreen-offer';

/**
 * Sends the onboarding form of a new player: name, the `colour`-th chip when given (onboarding offers the five free
 * colours only: 0..4), start. Asserts nothing about the screen after it: a room link lands on the online status screen.
 */
export async function submitOnboarding(page: Page, name: string, colour?: number): Promise<void> {
  await page.click('#ob-new'); await page.fill('#ob-name', name);
  if (colour !== undefined) await page.locator('#ob-color .chip').nth(colour).click();
  await page.click('#ob-go');
}

/** Names the new player on the open onboarding form, starts, and settles the fullscreen offer. */
export async function finishOnboarding(page: Page, name: string): Promise<void> {
  await page.fill('#ob-name', name); await page.click('#ob-go');
  await dismissFullscreenOffer(page);
}

/** The whole onboarding of a new player with the default colour, then the fullscreen offer settled. */
export async function onboard(page: Page, name: string): Promise<void> {
  await page.click('#ob-new');
  await finishOnboarding(page, name);
}

/** From the onboarding screen to the home screen of a new player, with the fullscreen offer settled. */
export async function onboardToHome(page: Page, name: string, colour = 0): Promise<void> {
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#ob-new')).toBeVisible();
  await submitOnboarding(page, name, colour);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-playbig')).toBeVisible();
  await dismissFullscreenOffer(page);
}
