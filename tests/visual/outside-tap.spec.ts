import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { collectErrors } from '../support/page-errors';
import { expectBooted, waitForBuildBoot } from './wait-for-state';
import { openReplayFixture } from './replay-viewer-helpers';
import { settleHome } from './menu-entry';

async function boot(page: Page, preset?: Record<string, string>) {
  if (preset) await seedPage(page, { preset });
  // Real clock: focus moves run on timers that the determinism harness would freeze.
  await page.goto('/dist/index.html');
}
/** A point on the dim overlay, outside the board: the top-left corner. */
const outside = (page: Page) => page.mouse.click(4, 4);
const screenShown = (page: Page, id: string) => expect(page.locator(`#${id}`)).toHaveJSProperty('hidden', false);

test('a tap on the overlay closes a panel like its X, with the history step and focus on the opener @desktop', async ({ page }) => {
  await boot(page, PRESETS.player);
  // Boot can still rebuild the toolbar and drop a focus set too early (seen in WebKit: Enter then hit the body).
  // Wait for the menu, then retry focus() until it sticks over a short settle window.
  await page.locator('#m-playbig').waitFor();
  const cog = page.locator('#settings-button');
  await expect(async () => {
    await cog.focus();
    await page.waitForTimeout(150);   // settle window: a boot rebuild may drop the focus within it, so the elapsed time is the assertion
    await expect(cog).toBeFocused();
  }).toPass();
  await page.keyboard.press('Enter');
  await screenShown(page, 'm-settings');
  await outside(page);
  await screenShown(page, 'm-step1');
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.locator('#settings-button')).toBeFocused();
  await page.goForward();   // the X's history step: the panel is one entry above home, so forward reopens it
  await screenShown(page, 'm-settings');
});

test('a drag that starts inside the board and ends outside does not close it @desktop', async ({ page }) => {
  await boot(page, PRESETS.player);
  await page.click('#settings-button');
  await screenShown(page, 'm-settings');
  const box = (await page.locator('#cardwrap').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(4, 4);
  await page.mouse.up();
  await screenShown(page, 'm-settings');
});

test('onboarding cannot be dismissed by an outside tap @desktop', async ({ page }) => {
  await boot(page);
  await expectBooted(page, '#m-onboard');
  await outside(page);
  await screenShown(page, 'm-onboard');
});

test('a screen with unsaved changes behaves as its X: the profile saves the edit and closes @desktop', async ({ page }) => {
  await boot(page, PRESETS.player);
  await settleHome(page);
  await page.click('#m-profile1'); await page.click('#pm-me'); await page.click('#me-edit');
  await screenShown(page, 'm-profile');
  await page.fill('#pf-name', 'Outside Tap');
  await outside(page);
  await screenShown(page, 'm-me');   // the X steps back to the own card it was opened from (#2325 T4)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities') ?? '[]')[0]?.name)).toBe('Outside Tap');
});

// Not @mobile on purpose: Playwright's touch emulation sends no pointerdown/click pair that differs from the mouse path here,
// and the gesture rule (press and click both on the overlay) is the same code for both.
test('a tap on the scene during a replay does nothing: the menu is visible but no card is open @desktop', async ({ page }, info) => {
  const errors = collectErrors(page);
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
  await openReplayFixture(page);
  await screenShown(page, 'm-replay-viewer');
  await page.mouse.click(640, 100);
  await screenShown(page, 'm-replay-viewer');
  expect(errors).toEqual([]);
});
