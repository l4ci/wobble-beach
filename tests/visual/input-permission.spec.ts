import { seedPage } from './boot-page';
import { expect, test, type Page, type Locator } from '@playwright/test';
import { expectBooted } from './wait-for-state';
import { dismissDueFullscreenOffer } from '../support/first-match';
import { openPlay, readSetupInputChoice, setupInputChoice } from './menu-entry';
import { finishOnboarding } from '../support/onboarding';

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
    await finishOnboarding(page, 'Tilt draft');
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
    await finishOnboarding(page, 'Keep touch');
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
    await finishOnboarding(page, 'Touch choice');
    await expect.poll(() => saved(page)).toEqual(['touch']);
  });

  test('a grant after submitting onboarding does not change the created profile @mobile', async ({ page }) => {
    await boot(page, 'deferred', lang);
    await tilt(page).click();
    await finishOnboarding(page, 'Submitted');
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
    await finishOnboarding(page, 'First');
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
    await finishOnboarding(page, 'Pad choice');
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
  async function openTournament(page: Page, stage: 'setup' | 'pairing' | 'paused', options: { savedTilt?: boolean } = {}) {
    await page.addInitScript(() => {
      const native = window.matchMedia.bind(window);
      window.matchMedia = query => {
        const result = native(query);
        if (query === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true });
        return result;
      };
    });
    await boot(page);
    if (options.savedTilt) {
      // A Tilt choice saved before the tournament: granted in onboarding, so every player slot starts with it.
      await tilt(page).click(); await answer(page, 'granted');
      await expect(tilt(page)).toHaveAttribute('aria-pressed', 'true');
    }
    await finishOnboarding(page, 'Tournament input');
    await openPlay(page); await page.locator('.modebtn[data-mode="tournament"]').click();
    await page.click('#t-players > .slot.add'); // Starting needs at least 3 players.
    if (stage !== 'setup') await startSeeded(page);
    if (stage === 'paused') {
      await page.click('#t-go'); await page.keyboard.press('Escape'); await page.click('#p-settings');
      return page.locator('#c-settings-dev1');
    }
    return stage === 'pairing' ? page.locator('#t-dev-0') : page.locator('#t-slot-device-0');
  }
  // Start seeds the bracket with Math.random. Pin it for that one click only, then restore it (#2526). With three players,
  // 0.25 seeds [1, 2, 0]: player 1 gets the bye and the first player, the profile, plays as the right side (#t-dev-1).
  const startSeeded = async (page: Page) => {
    await page.evaluate(seed => {
      const native = Math.random;
      Math.random = () => seed;
      document.getElementById('t-start')!.addEventListener('click', () => { Math.random = native; }, { once: true });
    }, 0.25);
    await page.click('#t-start');
  };
  const tourDevices = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('bv.tourPlayers') ?? '[]').map((p: { device: string }) => p.device));

  // #2457: every tournament match is two people at one device (#2439), so no tournament picker offers Tilt or asks for
  // sensor permission. A Tilt saved before stays visible, selected and disabled, so the player sees why Start is disabled.
  const noTilt = async (picker: Locator) => expect(await setupInputChoice(picker, /Neigung/)).toHaveCount(0);
  for (const stage of ['setup', 'pairing'] as const) {
    test(`${stage} offers no Tilt and asks for no permission @mobile`, async ({ page }) => {
      const picker = await openTournament(page, stage);
      await expect.poll(() => readSetupInputChoice(picker, /Touch/)).toMatchObject({ selected: true });
      await noTilt(picker);
      expect(await page.evaluate(() => window.inputPermission.calls)).toBe(0);
    });

    test(`${stage} keeps a saved Tilt visible and blocks the start with the tilt-local conflict @mobile`, async ({ page }) => {
      const picker = await openTournament(page, stage, { savedTilt: true });
      // The pinned seeding puts the player with the saved Tilt on the right pairing side.
      await expect.poll(() => readSetupInputChoice(stage === 'pairing' ? page.locator('#t-dev-1') : picker, /Neigung/))
        .toEqual({ selected: true, disabled: true });
      if (stage === 'setup') await startSeeded(page);
      await expect(page.locator('#tour .chip.on').filter({ hasText: /Neigung/ })).toHaveCount(1);
      await expect(page.locator('#t-input-conflict')).toHaveText(/Neigung/);
      await expect(page.locator('#t-go')).toBeDisabled();
      expect(await page.evaluate(() => window.inputPermission.calls)).toBe(1); // the onboarding grant only
    });
  }

  test('paused Settings offer no Tilt to either side and ask for no permission @mobile', async ({ page }) => {
    const picker = await openTournament(page, 'paused');
    await expect.poll(() => readSetupInputChoice(picker, /Touch/)).toMatchObject({ selected: true });
    await noTilt(picker);
    await noTilt(page.locator('#c-settings-dev2'));
    expect(await page.evaluate(() => window.inputPermission.calls)).toBe(0);
    await expect.poll(() => tourDevices(page)).not.toContain('tilt');
  });

  test('solo paused Settings ignores a grant after resuming @mobile', async ({ page }) => {
    await boot(page);
    await touch(page).click(); // Establish an explicit saved choice, rather than the implicit default.
    await finishOnboarding(page, 'Solo input');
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
