import { seedPage } from './boot-page';
import { expect, test, type Page, type Locator } from '@playwright/test';
import { expectBooted } from './wait-for-state';
import { dismissDueFullscreenOffer } from '../support/first-match';
import { dismissFullscreenOffer, openPlay, readSetupInputChoice, pickSetupInput } from './menu-entry';

const BUILD = '/dist/index.html';
type PermissionState = { calls: number; activated: boolean; resolve?: (value: 'granted' | 'denied') => void };
declare global { interface Window { inputPermission: PermissionState } }

async function boot(page: Page, mode: 'deferred' | 'throw' | 'absent' = 'deferred', lang = 'de'): Promise<void> {
  await page.addInitScript(({ mode }) => {
    const state: PermissionState = { calls: 0, activated: false };
    window.inputPermission = state;
    if (mode === 'absent') Object.defineProperty(window, 'DeviceOrientationEvent', { configurable: true, value: undefined });
    else {
      class OrientationEvent extends Event {
        static requestPermission(): Promise<'granted' | 'denied'> {
          state.calls++; state.activated = navigator.userActivation?.isActive ?? true;
          if (mode === 'throw') throw new Error('Sensor unavailable');
          return new Promise(resolve => { state.resolve = resolve; });
        }
      }
      Object.defineProperty(window, 'DeviceOrientationEvent', { configurable: true, value: OrientationEvent });
    }
  }, { mode, lang });
  await page.goto(BUILD);
  await expectBooted(page, '#m-onboard');
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await page.click('#ob-new');
}
/** One connected pad, so the otherwise disabled Gamepad option is selectable. */
const connectPad = (page: Page) => page.addInitScript(() => {
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{ index: 0, connected: true, id: 'Permission pad', mapping: 'standard', timestamp: 0, axes: [0, 0], buttons: [] }] });
});
const touch = (page: Page, id = 'ob-dev') => page.locator(`#${id}`).getByRole('button', { name: /Touch/ });
const tilt = (page: Page, id = 'ob-dev') => page.locator(`#${id}`).getByRole('button', { name: /Neigung|Tilt/ });
async function answer(page: Page, value: 'granted' | 'denied'): Promise<void> {
  await page.evaluate(value => window.inputPermission.resolve?.(value), value);
}
async function saved(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    const id = localStorage.getItem('bv.activeProfile');
    return JSON.parse(localStorage.getItem('bv.settings') ?? '{}').inputPreferences?.choices['profile:' + id];
  });
}

for (const lang of ['de', 'en']) test.describe(`permission ${lang}`, () => {
  test.use({ locale: lang === 'de' ? 'de-DE' : 'en-US' });

  test('tilt grant starts in the click and saves the explicit onboarding draft @mobile', async ({ page }) => {
    await boot(page, 'deferred', lang);
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'true');
    await tilt(page).click();
    expect(await page.evaluate(() => ({ calls: window.inputPermission.calls, activated: window.inputPermission.activated }))).toEqual({ calls: 1, activated: true });
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'true');
    await answer(page, 'granted');
    await expect(tilt(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'false');
    await page.fill('#ob-name', 'Tilt draft'); await page.click('#ob-go'); await dismissFullscreenOffer(page);
    await expect.poll(() => saved(page)).toEqual(['tilt']);
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    await expect(tilt(page, 'c-devs')).toHaveAttribute('aria-pressed', 'true');
  });
  for (const failure of ['denied', 'throw'] as const) test(`${failure} keeps Touch usable and saves defaults @mobile`, async ({ page }) => {
    await boot(page, failure === 'throw' ? 'throw' : 'deferred', lang);
    await tilt(page).click();
    if (failure === 'denied') await answer(page, 'denied');
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(tilt(page)).toHaveAttribute('aria-pressed', 'false');
    await page.fill('#ob-name', 'Keep touch'); await page.click('#ob-go'); await dismissFullscreenOffer(page);
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    await expect(touch(page, 'c-devs')).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expectBooted(page, '#m-settings');
    await page.click('#settings-tab-input');
    await expect(touch(page, 'c-devs')).toHaveAttribute('aria-pressed', 'true');
  });

  test('reselecting last active Touch cancels a pending grant @mobile', async ({ page }) => {
    await boot(page, 'deferred', lang);
    await tilt(page).click();
    await touch(page).click(); // Touch stays active, but this is a new user intent.
    await answer(page, 'granted');
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(tilt(page)).toHaveAttribute('aria-pressed', 'false');
    await page.fill('#ob-name', 'Touch choice'); await page.click('#ob-go'); await dismissFullscreenOffer(page);
    await expect.poll(() => saved(page)).toEqual(['touch']);
  });

  test('a grant after submitting onboarding does not change the created profile @mobile', async ({ page }) => {
    await boot(page, 'deferred', lang);
    await tilt(page).click();
    await page.fill('#ob-name', 'Submitted'); await page.click('#ob-go'); await dismissFullscreenOffer(page);
    await answer(page, 'granted');
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    await expect(touch(page, 'c-devs')).toHaveAttribute('aria-pressed', 'true');
    await expect(tilt(page, 'c-devs')).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await expectBooted(page, '#m-settings');
    await page.click('#settings-tab-input');
    await expect(touch(page, 'c-devs')).toHaveAttribute('aria-pressed', 'true');
  });

  for (const result of ['granted', 'denied'] as const) test(`late ${result} after a profile switch preserves the new profile choice @mobile`, async ({ page }) => {
    await connectPad(page);
    await boot(page, 'deferred', lang);
    await page.fill('#ob-name', 'First'); await page.click('#ob-go'); await dismissFullscreenOffer(page);
    await page.click('#settings-button'); await page.click('#settings-tab-input'); await tilt(page, 'c-devs').click();
    await page.click('#m-settings-back'); await page.click('#m-profile1'); await page.click('#me-edit');
    await page.locator('#pf-switch').getByRole('button', { name: /^\+ (Neu|New)$/ }).click();
    await page.click('#pf-back'); await page.click('#me-back'); await page.click('#settings-button'); await page.click('#settings-tab-input');
    await page.locator('#c-devs').getByRole('button', { name: /Gamepad/ }).click();
    await expect.poll(() => saved(page)).toEqual(['gamepad']);
    await answer(page, result);
    await expect(page.locator('#c-devs').getByRole('button', { name: /Gamepad/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(touch(page, 'c-devs')).toHaveAttribute('aria-pressed', 'false');
    await expect(tilt(page, 'c-devs')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => saved(page)).toEqual(['gamepad']);
  });

  test('without tilt, onboarding defaults independently of the guest and saves the one chosen Gamepad @mobile', async ({ page }) => {
    await seedPage(page, { preset: { 'bv.settings': JSON.stringify({ inputPreferences: { version: 2, choices: { guest: ['gamepad'] }, recovery: {}, deleted: [] } }) }, missing: 'bv.settings' });
    await connectPad(page);
    await boot(page, 'absent', lang);
    await expect(tilt(page)).toHaveCount(0);
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'true');
    const gamepad = page.locator('#ob-dev').getByRole('button', { name: /Gamepad/ });
    await expect(gamepad).toHaveAttribute('aria-pressed', 'false');
    await gamepad.click();
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(gamepad).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#ob-dev')).not.toContainText(/Alle Geräte|All devices/);
    await page.fill('#ob-name', 'Pad choice'); await page.click('#ob-go'); await dismissFullscreenOffer(page);
    await expect.poll(() => saved(page)).toEqual(['gamepad']);
    // No match started before the reload, so the deferred fullscreen offer opens on this home screen (#2160).
    await page.reload(); await dismissDueFullscreenOffer(page);
    await page.click('#settings-button'); await page.click('#settings-tab-input');
    await expect(touch(page, 'c-devs')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#c-devs').getByRole('button', { name: /Gamepad/ })).toHaveAttribute('aria-pressed', 'true');
  });

});

test.describe('tournament permission', () => {
  test.use({ locale: 'de-DE' });
  async function openTournament(page: Page, stage: 'setup' | 'pairing' | 'paused') {
    await page.addInitScript(() => {
      const native = window.matchMedia.bind(window);
      window.matchMedia = query => {
        const result = native(query);
        if (query === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true });
        return result;
      };
    });
    await boot(page);
    await page.fill('#ob-name', 'Tournament input'); await page.click('#ob-go'); await dismissFullscreenOffer(page);
    await openPlay(page); await page.locator('.modebtn[data-mode="tournament"]').click();
    await page.click('#t-players > .slot.add'); // Starting needs at least 3 players.
    if (stage !== 'setup') await page.click('#t-start');
    if (stage === 'paused') {
      await page.click('#t-go'); await page.keyboard.press('Escape'); await page.click('#p-settings');
      return page.locator('#c-settings-dev1');
    }
    return stage === 'pairing' ? page.locator('#t-dev-0') : page.locator('#t-slot-device-0');
  }
  const selectedDevice = (picker: Locator, name: RegExp) => expect.poll(() => readSetupInputChoice(picker, name)).toMatchObject({ selected: true });
  const tourDevices = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('bv.tourPlayers') ?? '[]').map((p: { device: string }) => p.device));

  // #2439: every tournament match is two people at one device. Setup and pairing still offer Tilt and run the permission
  // flow, but a granted Tilt shows the tilt-local conflict and Start stays disabled; the paused Settings refuse Tilt.
  for (const stage of ['setup', 'pairing'] as const) {
    test(`${stage} retains Touch until grant, then blocks the start with the tilt-local conflict @mobile`, async ({ page }) => {
      const picker = await openTournament(page, stage);
      const chooseTilt = () => pickSetupInput(picker, /Neigung/, { waitForSelection: false });
      const activeTouch = () => selectedDevice(picker, /Touch/);
      await chooseTilt();
      expect(await page.evaluate(() => window.inputPermission.activated)).toBe(true);
      await activeTouch();
      await answer(page, 'denied');
      await activeTouch();
      await chooseTilt(); await activeTouch();
      await answer(page, 'granted');
      await selectedDevice(picker, /Neigung/);
      await expect.poll(() => tourDevices(page)).toContain('tilt');
      if (stage === 'setup') {
        // Reverse the three seeds so the selected first player plays instead of receiving the bye.
        await page.evaluate(() => { Math.random = () => 0.25; });
        await page.click('#t-start');
      }
      await expect(page.locator('#tour .chip.on').filter({ hasText: /Neigung/ })).toHaveCount(1);
      await expect(page.locator('#t-input-conflict')).toHaveText(/Neigung/);
      await expect(page.locator('#t-go')).toBeDisabled();
      await expect(page.locator('#tilthud')).toHaveJSProperty('hidden', true);
      await expect(page.locator('#tiltperm')).toHaveJSProperty('hidden', true);
    });

    test(`${stage} ignores a grant after a newer choice @mobile`, async ({ page }) => {
      const picker = await openTournament(page, stage);
      await pickSetupInput(picker, /Neigung/, { waitForSelection: false });
      await pickSetupInput(picker, /Touch/);
      await answer(page, 'granted');
      await selectedDevice(picker, /Touch/);
      await expect.poll(() => tourDevices(page)).not.toContain('tilt');
    });

    test(`${stage} ignores a grant after leaving its screen @mobile`, async ({ page }) => {
      const picker = await openTournament(page, stage);
      await pickSetupInput(picker, /Neigung/, { waitForSelection: false });
      await page.click(stage === 'setup' ? '#t-start' : '#t-go');
      await answer(page, 'granted');
      await expect.poll(() => tourDevices(page)).not.toContain('tilt');
      if (stage === 'setup') await page.click('#t-go');
      await expect(page.locator('#tilthud')).toHaveJSProperty('hidden', true);
    });
  }

  test('paused Settings refuse Tilt for both sides and ask for no permission @mobile', async ({ page }) => {
    const picker = await openTournament(page, 'paused');
    await expect.poll(() => readSetupInputChoice(picker, /Neigung/)).toMatchObject({ disabled: true, selected: false });
    await expect.poll(() => readSetupInputChoice(page.locator('#c-settings-dev2'), /Neigung/)).toMatchObject({ disabled: true });
    expect(await page.evaluate(() => window.inputPermission.calls)).toBe(0);
    await expect.poll(() => tourDevices(page)).not.toContain('tilt');
  });

  test('solo paused Settings ignores a grant after resuming @mobile', async ({ page }) => {
    await boot(page);
    await touch(page).click(); // Establish an explicit saved choice, rather than the implicit default.
    await page.fill('#ob-name', 'Solo input'); await page.click('#ob-go'); await dismissFullscreenOffer(page);
    await openPlay(page); await page.locator('.modebtn[data-mode="bot"]').click();
    await page.click('#m-play'); await page.keyboard.press('Escape'); await page.click('#p-settings');
    await page.click('#settings-tab-input');
    await tilt(page, 'c-devs').click();
    await expect(touch(page, 'c-devs')).toHaveAttribute('aria-pressed', 'true');
    await page.click('#m-settings-back'); await page.click('#p-resume'); await answer(page, 'granted');
    await expect(page.locator('#tilthud')).toHaveJSProperty('hidden', true);
    await expect.poll(() => saved(page)).toEqual(['touch']);
  });
});
