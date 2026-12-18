import type { Locator, Page } from '@playwright/test';

/** The zoom a menu element is laid out with (#2584): the product of its ancestors' `zoom`. Rects are in window pixels, CSS lengths are this much larger. */
export const zoomAt = (target: Locator): Promise<number> =>
  target.evaluate(el => { let z = 1; for (let n: Element | null = el; n; n = n.parentElement) z *= Number.parseFloat(getComputedStyle(n).zoom) || 1; return z; });

/** The factor the menu publishes as `--ui-scale`. */
export const menuFactor = (page: Page): Promise<number> =>
  page.evaluate(() => Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1);
