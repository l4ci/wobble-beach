import { expect, type Locator } from '@playwright/test';
import { uiScale } from '../../src/config/ui-scale';

/**
 * The menu factor (#2584) of a page or frame: the value the page published as `--ui-scale`, checked against the exported
 * `uiScale` for the window it runs in (isolated UI-library atoms publish 1 on purpose).
 */
export async function menuScale(scope: { locator(selector: string): Locator }): Promise<number> {
  const { published, width, height } = await scope.locator('body').evaluate(() => ({
    published: Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1, width: innerWidth, height: innerHeight }));
  if (published !== 1) expect(published, 'the published factor is uiScale of the window').toBeCloseTo(uiScale(width, height), 3);
  return published;
}

/**
 * A size in window pixels against its value in the menu's own lengths. Factor 1: the exact old number. Above 1: the factor times
 * it, within `tolerance` px for the fractional-zoom snapping the caller measured (state the measured value where it is passed).
 */
export function expectPx(actual: number | undefined, local: number, k: number, message?: string, tolerance = 0.05): void {
  if (k === 1) expect(actual, message).toBe(local);
  else expect(Math.abs((actual ?? Number.NaN) - local * k), `${message ?? 'size'}: ${actual} vs ${local} x ${k}`).toBeLessThanOrEqual(tolerance);
}

/**
 * The factor of the home's logo block and bottom rows (`--home-k`, app/menu-scene-layout.ts): the menu factor, lowered where the wobble would
 * shrink. Without the property (factor 1, or a page that never settled a home layout) it is the menu factor.
 */
export async function homeFactor(scope: { locator(selector: string): Locator }): Promise<number> {
  const home = await scope.locator('#menu').evaluate(menu => Number.parseFloat(menu.style.getPropertyValue('--home-k')));
  return Number.isFinite(home) && home > 0 ? home : menuScale(scope);
}
