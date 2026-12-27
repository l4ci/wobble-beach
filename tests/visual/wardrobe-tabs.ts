import type { FrameLocator, Page } from '@playwright/test';

/** A page, or the frame of a UI-library case. */
type Scope = Page | FrameLocator;

/**
 * Selects a wardrobe tab the way a player does (#2934): its category button, and for a season, while two or more run, its button in
 * the row above the items. `tap` is for specs that test touch input; it needs a touch context.
 */
export async function pickTab(scope: Scope, tab: string, how: 'click' | 'tap' = 'click'): Promise<void> {
  const season = scope.locator(`#inv-subcats:not([hidden]) [data-chip="${tab}"]`);
  if (!tab.startsWith('seasonal:')) await scope.locator(`#inv-cats [data-chip="${tab}"]`)[how]();
  else if (!await season.count()) await scope.locator('#inv-cats [data-chip="seasons"]')[how]();
  if (await season.count()) await season[how]();
}
