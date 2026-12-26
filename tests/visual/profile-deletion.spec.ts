import { seedPage } from './boot-page';
import { clickHomeEntry, dismissFullscreenOffer, settleHome } from './menu-entry';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { menuFactor, expectPx } from './menu-scale';
import { BOOT_TIMEOUT_MS, expectBooted } from './wait-for-state';
import { sessionJson, stubApi } from '../support/cloud-api';
import { collectPageErrors } from '../support/page-errors';

/** A panel that opens or closes animates for 200 ms (#1116); a size read during that time is wrong. */
const settled = (page: Page) => page.waitForFunction(() => !document.querySelector('#cardwrap.is-closing') && !document.getAnimations().some(a => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity));

test.use({ locale: 'en-US' });

async function boot(page: Page, preset = PRESETS.player, cloud = false): Promise<void> {
  await page.goto(`/${cloud ? 'dist-cloud' : 'dist'}/index.html`);
  await seedPage(page, { preset, clear: true, now: true });
  await page.clock.install();   // the 5 s confirm countdown (#pf-del-go) passes via runFor, not in real time
  await page.reload();
  await expectBooted(page);
}

/** `countdown = 5` in the confirm control, one tick per second. */
const DELETE_COUNTDOWN_MS = 5000;

async function confirmDeletion(page: Page): Promise<void> {
  await page.click('#pf-del');
  await expect(page.locator('#pf-del-go')).toBeDisabled();
  await expect(page.locator('#pf-del-cancel')).toBeVisible();
  await page.clock.runFor(DELETE_COUNTDOWN_MS + 500);
  await expect(page.locator('#pf-del-go')).toBeEnabled({ timeout: BOOT_TIMEOUT_MS });
  await page.click('#pf-del-go');
}

for (const lang of ['de', 'en']) test(`stats and achievements keep navigation without a reset (${lang}) @desktop @mobile`, async ({ page }) => {
  await boot(page, { ...PRESETS.player, 'bv.settings': JSON.stringify({ ...JSON.parse(PRESETS.player['bv.settings']), lang }) });
  // #2325 T4: the statistics open from the own card, the achievements from the home entry.
  await settleHome(page);
  await page.click('#m-profile1'); await page.click('#pm-me');
  await page.click('#me-stats');
  await expect(page.locator('#pf-stats .beach')).toBeVisible();
  await expect(page.locator('[id^="pf-reset"]')).toHaveCount(0);
  await expect(page.locator('#pf-del')).toBeHidden();
  await page.click('#st-back');
  await page.click('#me-back');
  await page.click('#m-ach1');
  await expect(page.locator('#pf-ach .achr')).not.toHaveCount(0);
  await expect(page.locator('[id^="pf-reset"]')).toHaveCount(0);
  await page.click('#st-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});

for (const cloud of [false, true]) test(`last profile deletion returns to a usable intro (${cloud ? 'signed in' : 'local'}) @desktop @mobile`, async ({ page }) => {
  const accountMutations: string[] = [];
  // A reload cancels the session refresh (`GET /api/account`) still in flight; WebKit reports that cancelled fetch as a page error
  // although the product handles the rejection and the spec still asserts the signed-in state after the final reload.
  // Under load WebKit's error.message can arrive cut down to "/localhost:4173/api/account due to …", so the prefix is optional.
  const cancelledSessionRefresh = /^(Fetch API cannot load )?(https?:)?\/{1,2}[^/\s]+\/api\/account due to access control checks\.$/;
  const errors = collectPageErrors(page, error => cancelledSessionRefresh.test(error.message));
  if (cloud) await stubApi(page, { session: sessionJson({ accountId: 'kept-account' }), rest: 503, answer: (route, path, request) => {
    if (!path.startsWith('/api/account') || request.method() === 'GET') return undefined;
    accountMutations.push(path);
    return route.fulfill({ status: 503, json: {} });
  } });
  const settings = { ...JSON.parse(PRESETS.player['bv.settings']), inputPreferences: {
    version: 1, choices: { 'profile:prof0001': ['gamepad'] }, recovery: { 'profile:prof0001': ['arrows'] }, deleted: [],
  } };
  await boot(page, { ...PRESETS.player, 'bv.settings': JSON.stringify(settings) }, cloud);
  if (cloud) await expect(page.locator('#m-profile1')).toHaveClass(/account-warn/);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.stats.prof0001'))).not.toBeNull();
  await settleHome(page);
  await page.click('#m-profile1'); await page.click('#pm-me'); await page.click('#me-edit');
  await expect(page.locator('#pf-del')).toBeVisible();
  await page.click('#pf-del');
  await expect(page.locator('#pf-del-box')).toHaveAttribute('role', 'group');
  await expect(page.locator('#pf-del-cancel')).toBeFocused();
  // The card scales while it opens (#1116): measure the painted box once the animation has ended.
  await settled(page);
  const k = await menuFactor(page);
  for (const id of ['#pf-del-cancel', '#pf-del-go']) expectPx((await page.locator(id).boundingBox())!.height, 32, k, `${id} height is 32`);   // measured at 1280x800: 38.390625 for 38.4 (0.01 px)
  await page.click('#pf-del-cancel');
  await expect(page.locator('#pf-del')).toBeVisible();
  await expect(page.locator('#pf-del')).toBeFocused();
  await settled(page);
  expectPx((await page.locator('#pf-del').boundingBox())!.height, 32, await menuFactor(page), '#pf-del height is 32');   // measured at 1280x800: 38.390625 for 38.4 (0.01 px)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!))).toHaveLength(1);
  await confirmDeletion(page);
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-profile')).toHaveJSProperty('hidden', true);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!))).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('bv.activeProfile'))).toBe('');
  expect(await page.evaluate(() => localStorage.getItem('bv.stats.prof0001'))).toBeNull();
  const inputs = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).inputPreferences);
  expect(inputs.choices).not.toHaveProperty('profile:prof0001');
  expect(inputs.recovery).not.toHaveProperty('profile:prof0001');
  expect(inputs.deleted).toContain('profile:prof0001');
  // Cover both the immediate intro and a reload over the historical migration source.
  if (cloud) {
    await page.reload();
    await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
  }
  await page.click('#ob-new'); await page.fill('#ob-name', 'Fresh start');
  await page.selectOption('#ob-country', 'FR');
  await page.click('#ob-go'); await dismissFullscreenOffer(page);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-profile1')).toContainText('Fresh start');
  await clickHomeEntry(page, '#m-profile1'); await page.click('#pm-me');
  await page.click('#me-stats');
  await expect(page.locator('#pf-stats #st-play')).toBeVisible();   // no match yet: the empty screen (#2881)
  await expect(page.locator('#pf-stats [data-stat]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#m-profile1')).toContainText('Fresh start');
  if (cloud) await expect(page.locator('#m-profile1')).toHaveClass(/account-warn/);
  expect(accountMutations).toEqual([]);
  expect(errors).toEqual([]);
});

test('deleting one of several profiles keeps the first remaining profile and toast @desktop @mobile', async ({ page }) => {
  await boot(page, PRESETS.twoProfiles);
  await settleHome(page);
  await page.click('#m-profile1'); await page.click('#pm-me'); await page.click('#me-edit');
  await confirmDeletion(page);
  // The editor closes; "My profile" behind it shows the profile that is active now.
  await expect(page.locator('#m-profile')).toHaveJSProperty('hidden', true);
  await expect(page.locator('#m-me .me-name')).toContainText('Gast');
  await expect(page.locator('#toast')).toContainText('Profile “Volker” deleted.');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.activeProfile'))).toBe('prof0002');
  await page.reload();
  await expect(page.locator('#m-profile1')).toContainText('Gast');
});
