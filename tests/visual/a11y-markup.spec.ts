import { bootPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './errors';
import { PRESETS } from './presets';
import { contrast, parseColor } from '../support/contrast';
import { expectBooted } from './wait-for-state';

// Accessibility markup of the production build (#831, #833, #836, #837, #839, #841). No pixels are compared.
const BUILD = '/dist/index.html';

/** Starts on the home screen with an existing profile, independent of the onboarding views. */
async function home(page: Page): Promise<void> {
  // bootPage polls the hook from the runner: page.waitForFunction polls on the page's animation frames, which the
  // deterministic clock freezes, so a hook that mounts after the load event was never seen (#2190).
  await bootPage(page, { preset: PRESETS.player, clock: 'deterministic', url: BUILD + '?wbdebug=1' });
  await page.evaluate(() => window.__tick(5));
  await expectBooted(page);
}

// Under gate load the app can mount after the load event; a wait that polls on the page's frozen animation frames then
// never looks again (#2190). Holding back the chunk that installs the hook makes that order certain.
test('home() still boots when the app mounts after the load event (#2190) @desktop', async ({ page }) => {
  let held = 0;
  await page.route('**/assets/wiring-*.js', async route => { held++; await new Promise(r => setTimeout(r, 1_000)); await route.continue(); });
  await home(page);
  expect(held, 'the chunk that installs the hook was held back').toBeGreaterThan(0);
  expect(await page.evaluate(() => !!window.__wbDebug)).toBe(true);
});

test('menu screens: zoom allowed, main landmark, h1 title, dialog card, hidden page behind (#831 #833 #839 #841) @desktop', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
  await expect(page.locator('main#menu')).toHaveCount(1);
  for (const id of ['wrap', 'version']) await expect(page.locator('#' + id)).not.toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#m-inv1')).not.toHaveAttribute('aria-describedby', /.+/);
  await page.click('#settings-button'); await page.click('#settings-credits');   // the credits live in the settings (#1233)
  await expect(page.locator('#m-credits')).toHaveJSProperty('hidden', false);
  await expect(page.locator('h1#m-title')).toBeVisible();
  await expect(page.locator('#m-credits')).toHaveAttribute('role', 'dialog');
  await expect(page.locator('#m-credits')).toHaveAccessibleName(/\S/);
  for (const id of ['wrap', 'help', 'version']) await expect(page.locator('#' + id)).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#toast')).toHaveAttribute('role', 'status');
  await expect(page.locator('#toast')).toHaveAttribute('aria-live', 'polite');
  expect(errors).toEqual([]);
});

test('profile card: dialog name, name input and dice button are named (#836 #839) @desktop', async ({ page }) => {
  await home(page);
  await page.click('#m-profile1'); await page.click('#me-edit');
  await expect(page.locator('#m-profile')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-profile')).toHaveAccessibleName(/\S/);
  await expect(page.locator('#pf-name')).toHaveAccessibleName('Name');
  await expect(page.locator('#pf-rnd')).toHaveAccessibleName('Random name');
});

test('the match canvas is an image with a name and zoom is locked while it is the surface (#831 #837) @desktop', async ({ page }) => {
  await page.goto(BUILD);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  // The canvas attributes are static HTML. Wait for startup before hiding the menu, otherwise
  // boot's openMenu('start') can reopen onboarding after this test switches to the match surface.
  await expectBooted(page, '#m-onboard');
  await expect(page.locator('canvas#c')).toHaveAttribute('role', 'img');
  await expect(page.locator('canvas#c')).toHaveAttribute('aria-label', 'Beach volleyball match');
  await page.evaluate(() => document.getElementById('menu')!.classList.add('hidden'));
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /user-scalable=no/);
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/);
  await page.evaluate(() => document.getElementById('menu')!.classList.remove('hidden'));
  await expect(page.locator('meta[name=viewport]')).not.toHaveAttribute('content', /user-scalable/);
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/);
});

test('keyboard focus ring on a card control reaches 3:1 against the card (#835) @desktop', async ({ page }) => {
  await home(page);
  await page.click('#settings-button');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await page.click('#settings-tab-input'); // the first chip lives on the Input tab
  // A key press first, so a script focus counts as keyboard focus (:focus-visible); Safari's Tab skips buttons by default.
  await page.keyboard.press('Tab');
  await page.evaluate(() => document.querySelector<HTMLElement>('#m-settings .chip')!.focus());
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement, s = getComputedStyle(el);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), color: s.outlineColor, card: getComputedStyle(el.closest('.cv')!).backgroundColor };
  });
  expect(ring.style).toBe('solid');
  expect(ring.width).toBeGreaterThanOrEqual(3);
  expect(contrast(parseColor(ring.color), parseColor(ring.card))).toBeGreaterThanOrEqual(3);
});

test('onboarding: one visible h1 and a named dialog on every view (#891 #933) @desktop @mobile', async ({ page }) => {
  await page.route('**/api/**', route => route.request().url().endsWith('/account/login')
    ? route.fulfill({ status: 202, json: { status: 'sent' } }) : route.fulfill({ status: 401, json: {} }));
  await page.goto('/dist-cloud/index.html');
  const card = page.locator('#m-onboard');
  async function heading(id: string): Promise<void> {
    await expect(page.locator('h1:visible')).toHaveCount(1);
    const own = page.locator('#' + id);
    await expect(own).toBeVisible();
    await expect(card).toHaveAccessibleName(id === 'ob-heading' ? 'Wobble Beach' : (await own.textContent())!);
    await expect(card).toHaveAttribute('aria-labelledby', id);
  }
  await expect(card).toHaveJSProperty('hidden', false);
  await heading('ob-heading');
  await page.click('#ob-new');
  await heading('ob-profile-heading');
  await expect(page.locator('#m-title')).toBeHidden();
  await page.click('#ob-back');
  await heading('ob-heading');
  await page.click('#ob-login');
  await heading('ob-login-heading');
  await page.fill('#ob-email', 'a@b.test');
  await page.click('#ob-login-send');
  await expect(page.locator('#ob-mail')).toBeVisible();
  await heading('ob-mail-heading');
  await page.click('#ob-login-back');
  await heading('ob-heading');
});
