import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { collectErrors } from '../support/page-errors';
import { expectBooted } from './wait-for-state';

// Regression for #55: on a small viewport the card overlays must stay fully reachable,
// with the headline (.ptitle) and the .actions bar kept inside the viewport while the content scrolls.
const BUILD = '/dist/index.html';

test.use({ viewport: { width: 390, height: 500 } });

async function load(page: Page): Promise<void> {
  await page.goto(BUILD);
  await seedPage(page, { preset: PRESETS.player, clear: true, now: true });
  await page.reload();
  await expectBooted(page);
}

/** The box lies fully inside the viewport right now (no scrolling): used for the pinned headline and button bar. */
async function visible(page: Page, sel: string): Promise<void> {
  const loc = page.locator(sel).first();
  const box = await loc.boundingBox();
  const vp = page.viewportSize()!;
  expect(box, `${sel} has a box`).not.toBeNull();
  expect(box!.y, `${sel} top`).toBeGreaterThanOrEqual(0);
  expect(box!.x, `${sel} left`).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${sel} bottom`).toBeLessThanOrEqual(vp.height);
  expect(box!.x + box!.width, `${sel} right`).toBeLessThanOrEqual(vp.width);
}

/** Scrolls the element into view, then asserts it is fully inside the viewport. Fails when the scroll range is incomplete. */
async function reachable(page: Page, sel: string): Promise<void> {
  await page.locator(sel).first().scrollIntoViewIfNeeded();
  await visible(page, sel);
}

test.describe('overlays on a small viewport @desktop', () => {
  test('credits: headline and back button stay visible', async ({ page }) => {
    const errors = collectErrors(page);
    await load(page);
    await page.click('#settings-button'); await page.click('#settings-credits');   // the credits live in the settings (#1233)
    await expect(page.locator('#m-credits')).toHaveJSProperty('hidden', false);
    await visible(page, '#m-title');
    await visible(page, '#m-credits-back');
    // bottom of the credits text scrolls into reach
    await reachable(page, '#m-credits h3:last-of-type');
    // still visible after scrolling to the end
    await page.locator('#cardwrap > .cv:not([hidden])').evaluate(e => { e.scrollTop = e.scrollHeight; });
    await visible(page, '#m-title');
    await visible(page, '#m-credits-back');
    await page.locator('#cardwrap > .cv:not([hidden])').evaluate(e => { e.scrollTop = 0; });
    await visible(page, '#m-title');
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('profile achievements: first achievement and save button reachable', async ({ page }) => {
    await load(page);
    await settleHome(page);
    await page.click('#m-quests'); await page.click('#goals-tab-ach');
    await reachable(page, '#pf-ach .achr');
    await visible(page, '#m-title');
    await visible(page, '#quest-close');
    await page.locator('#pf-ach .achr').last().scrollIntoViewIfNeeded();
    await visible(page, '#quest-close');
  });

  test('settings: headline and back button reachable', async ({ page }) => {
    await load(page);
    await page.click('#settings-button');
    await visible(page, '#m-title');
    await visible(page, '#m-settings-back');
  });

  test('settings: help tooltip stays in the panel, Escape closes it (#109)', async ({ page }) => {
    await load(page);
    await page.click('#settings-button');
    const btn = page.locator('#h-purist .helpbtn'), panel = page.locator('#h-purist .helppanel');
    await expect(panel).toBeHidden();
    await btn.click();
    await expect(panel).toBeVisible();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    const p = (await panel.boundingBox())!, c = (await page.locator('#m-settings').boundingBox())!;
    expect(p.x).toBeGreaterThanOrEqual(c.x - 1);
    expect(p.x + p.width).toBeLessThanOrEqual(c.x + c.width + 1);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await btn.focus(); await page.keyboard.press('Enter');
    await expect(panel).toBeVisible();
    await page.mouse.click(2, 2);
    await expect(panel).toBeHidden();
  });

  test('onboarding: headline and submit button reachable', async ({ page }) => {
    // A new browser context has an empty storage, so the first load already shows the onboarding. A clear plus
    // reload during that boot once hung on WebKit until the 60 s test timeout (gate of 2026-12-19, #2768).
    await page.goto(BUILD);
    await expectBooted(page, '#m-onboard');
    await visible(page, '#ob-new');
    await visible(page, '#ob-login');
    await page.click('#ob-new');
    await visible(page, '#ob-profile-heading');
    await visible(page, '#ob-go');
  });
});
