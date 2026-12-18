import type { Locator } from '@playwright/test';

/** The menu factor (#2584) the frame published as `--ui-scale`: rects are in window pixels, CSS lengths are laid out this much larger. */
export const menuScale = (scope: { locator(selector: string): Locator }): Promise<number> =>
  scope.locator('body').evaluate(() => Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1);
