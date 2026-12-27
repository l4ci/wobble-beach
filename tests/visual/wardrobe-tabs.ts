import type { FrameLocator, Page } from '@playwright/test';

/** A page, or the frame of a UI-library case. */
type Scope = Page | FrameLocator;
const LEVEL_ONE = ['featured', 'seasons', 'sets', 'ball', 'wobble'];

/**
 * Selects a wardrobe tab the way a player does (#2608): its level 1 entry first (New, Seasons, Sets, Ball or Wobble), then its tab
 * on the second row when it has one. Wobble categories and, with two seasons running, the seasons sit on the second row.
 * Upright (#2934) every category is a button of the one row, and `pickTab` presses it there; Wobble
 * itself has no button there and stands for its first category, as on the second row.
 * `tap` is for specs that test touch input; it needs a touch context.
 */
export async function pickTab(scope: Scope, tab: string, how: 'click' | 'tap' = 'click'): Promise<void> {
  const direct = scope.locator(`#inv-cats [data-chip="${tab}"]`);
  if (await direct.count()) { await direct[how](); return; }
  if (tab === 'wobble' && !await scope.locator('#inv-cats [data-chip="wobble"]').count()) return pickTab(scope, 'color', how);
  const group = LEVEL_ONE.includes(tab) ? tab : tab.startsWith('seasonal:') ? 'seasons' : 'wobble';
  const second = scope.locator(`#inv-subcats:not([hidden]) [data-chip="${tab}"]`);
  if (tab !== group && !await second.count()) await scope.locator(`#inv-cats [data-chip="${group}"]`)[how]();
  if (await second.count()) await second[how]();
  else if (tab === group) await scope.locator(`#inv-cats [data-chip="${group}"]`)[how]();
}
