import type { Locator } from '@playwright/test';
export { menuScale as menuFactor, expectPx } from '../support/menu-scale';

/** The zoom a menu element is laid out with (#2584): the product of its ancestors' `zoom`. Rects are in window pixels, CSS lengths are this much larger. */
export const zoomAt = (target: Locator): Promise<number> =>
  target.evaluate(el => { let z = 1; for (let n: Element | null = el; n; n = n.parentElement) z *= Number.parseFloat(getComputedStyle(n).zoom) || 1; return z; });
