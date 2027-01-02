import { expect, test } from '../support/test';
import type { Page } from '@playwright/test';
import { bootPage } from './boot-page';
import { PRESETS, unlockedWardrobe } from './presets';
import { pickTab } from './wardrobe-tabs';

/** The search of the wardrobe (#3312): open, results of every tab, acting on a result, the empty state and the way back. */
async function openWardrobe(page: Page): Promise<void> {
  await bootPage(page, { preset: unlockedWardrobe(PRESETS.playerGold), clock: 'deterministic' });
  await page.addStyleTag({ content: '*, *::before, *::after { animation:none !important; transition:none !important; }' });
  await page.locator('#m-inv1').click();
  await page.evaluate(() => window.__tick(25));
  await expect(page.locator('#m-inventory')).toBeVisible();
}

const field = (page: Page) => page.locator('#inv-search-text');
const button = (page: Page) => page.locator('#inv-search-open');
const savedBall = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].ball as string);

test('search finds sets, items and balls, acts as their tab and returns to it @desktop @mobile', async ({ page }) => {
  await openWardrobe(page);
  await pickTab(page, 'ball');
  const ball = (await page.locator('#inv-grid [data-part="ball:marble"] .cosmetic-name > b').textContent())!.trim();
  await pickTab(page, 'head-top');
  const cap = (await page.locator('#inv-grid [data-part="cap"] .cosmetic-name > b').textContent())!.trim();
  await expect(field(page)).toBeHidden();

  await button(page).click();
  await expect(field(page)).toBeFocused();
  await expect(page.locator('#inv-cats')).toBeHidden();
  expect(await field(page).evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);

  await field(page).fill('PIRA');
  await expect(page.locator('#inv-grid [data-set="pirate"]')).toBeVisible();
  await expect(page.locator('#inv-grid [data-part="cap"]')).toHaveCount(0);
  await field(page).fill(cap.toLowerCase());
  await expect(page.locator('#inv-grid [data-part="cap"]')).toBeVisible();

  // A ball from another tab is bought and worn from the results.
  await field(page).fill(ball.toUpperCase());
  await page.locator('#inv-grid [data-part="ball:marble"]').click();
  await page.locator('#inv-buy').click();
  await expect.poll(() => savedBall(page)).toBe('ball:marble');
  await expect(page.locator('#inv-grid [data-part="ball:marble"]')).toHaveAttribute('aria-pressed', 'true');
  // The purchase toast lies over the header row of a phone until it goes.
  await page.locator('#toast button').click();

  await button(page).click();
  await expect(field(page)).toBeHidden();
  await expect(page.locator('#inv-cats [data-chip="head-top"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#inv-grid [data-part="cap"]')).toBeVisible();
  await button(page).click();
  await expect(field(page)).toHaveValue('');
});

test('a search without a result offers to clear it, and Escape and the keyboard work @desktop', async ({ page }) => {
  await openWardrobe(page);
  await button(page).focus();
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('qqqq');
  await expect(page.locator('#inv-grid .empty-state')).toBeVisible();
  await page.locator('#inv-search-reset').click();
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();
  await expect(page.locator('#inv-grid .empty-state')).toHaveCount(0);

  await page.keyboard.type('pira');
  await page.keyboard.press('Enter');
  await expect(page.locator('#inv-grid button').first()).toBeFocused();
  await field(page).focus();
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveValue('');
  // An empty field gives up the focus, as every text field; the next Escape closes the search.
  await page.keyboard.press('Escape');
  await expect(field(page)).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field(page)).toBeHidden();
  await expect(page.locator('#m-inventory')).toBeVisible();

  // The next visit starts without a search.
  await button(page).click();
  await page.locator('#inv-back').click();
  await page.locator('#m-inv1').click();
  await expect(field(page)).toBeHidden();
});

for (const [name, width, height] of [['upright', 390, 470], ['on its side', 844, 200]] as const) {
  test(`the field stays in view with an on-screen keyboard, held ${name} @mobile`, async ({ page }) => {
    await page.setViewportSize({ width, height: name === 'upright' ? 844 : 390 });
    await openWardrobe(page);
    await button(page).click();
    await field(page).fill('pira');
    await page.setViewportSize({ width, height });   // what the keyboard leaves
    await expect(field(page)).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#inv-grid .inv-tile').first()).toBeInViewport();
  });
}
