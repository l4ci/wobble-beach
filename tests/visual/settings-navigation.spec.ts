import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { expectBooted } from './wait-for-state';
import { openPlay } from './menu-entry';

async function boot(page: Page, preset: keyof typeof PRESETS = 'player') {
  await page.addInitScript(p => { (window as unknown as { __preset: unknown }).__preset = p; }, PRESETS[preset]);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
}
async function settingsRoundTrip(page: Page, source: string) {
  await page.locator('#settings-button').click();
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator(source)).toHaveJSProperty('hidden', false);
  await expect(page.locator('#settings-button')).toBeFocused();
}

test('settings return preserves Play, unfinished setup and tournament bracket @desktop @mobile', async ({ page }) => {
  await boot(page, 'tournament');
  await settingsRoundTrip(page, '#m-step1');
  await openPlay(page); await finishAnimations(page);
  await settingsRoundTrip(page, '#m-sub');
  await page.click('[data-mode="bot"]'); await finishAnimations(page);
  await page.locator('#c-sets .chip').last().click();
  const format = await page.locator('#c-sets .chip.on').textContent();
  await settingsRoundTrip(page, '#m-step2');
  await expect(page.locator('#c-sets .chip.on')).toHaveText(format!);
  await expect(page.locator('#m-play')).toBeVisible();
  await page.click('#m-back'); await finishAnimations(page);
  await page.click('[data-mode="tournament"]'); await finishAnimations(page);
  await settingsRoundTrip(page, '#m-tour');
  await page.click('#t-start'); await page.evaluate(() => window.__tick(10)); await finishAnimations(page);
  const bracket = await page.locator('#t-bracket').textContent();
  await page.click('#settings-button');
  await expect(page.locator('#tour')).toHaveClass(/hidden/);
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.click('#m-settings-back');
  await expect(page.locator('#tour')).not.toHaveClass(/hidden/);
  await expect(page.locator('#t-bracket')).toHaveText(bracket!);
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
});

test('settings return from live local play remains paused until Resume @desktop @mobile', async ({ page }) => {
  await boot(page);
  await openPlay(page); await page.click('[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => window.__tick(200));
  await page.click('#menubtn'); await finishAnimations(page);
  await page.click('#p-settings');
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.click('#m-settings-back');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-resume')).toBeFocused();
  const state = () => page.evaluate(() => { const m = window.__wbDebug!.online.world(); return { phase: m.phase, ball: m.ball, blobs: m.blobs, score: m.score }; });
  const before = await state();
  expect(before.phase).toBe('paused');
  await page.evaluate(() => window.__tick(30));
  expect(await state()).toEqual(before);
  // Resume remains an explicit action after returning from the editor.
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  await page.click('#p-resume');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  expect((await page.evaluate(() => window.__wbDebug!.setBreak())).phase).not.toBe('paused');
});

test('settings return remains usable after a direct Account link @desktop', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({
    status: new URL(route.request().url()).pathname === '/api/account' ? 401 : 200, json: {},
  }));
  await page.addInitScript(preset => { (window as unknown as { __preset: unknown }).__preset = preset; }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist-cloud/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await expectBooted(page);
  await page.evaluate(() => { location.hash = 'account-token=pending-link'; });
  await expect(page.locator('#pf-account')).toBeVisible();
  await page.click('#pf-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await settingsRoundTrip(page, '#m-step1');
});

test('account link arriving while Settings is open from the main menu returns to Settings @desktop', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({
    status: new URL(route.request().url()).pathname === '/api/account' ? 401 : 200, json: {},
  }));
  await page.addInitScript(preset => { (window as unknown as { __preset: unknown }).__preset = preset; }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist-cloud/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await page.locator('#settings-button').click();
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.evaluate(() => { location.hash = 'account-token=pending-link'; });
  await expect(page.locator('#pf-account')).toBeVisible();
  await page.click('#pf-back');
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.click('#m-settings-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});

test.describe('tournament setup ribbon returns', () => {
  test.use({ locale: 'de-DE' });
  for (const back of ['button', 'Escape'] as const) test(`tournament setup restores its ribbon after Settings, language and profile by ${back} @desktop @mobile`, async ({ page }) => {
    await boot(page, 'tournament'); await openPlay(page);
    await page.click('[data-mode="tournament"]'); await finishAnimations(page);
    // The tournament fixture starts with four guests; attach the host to exercise the real Edit route.
    await page.locator('#t-players > .slot').first().getByRole('button', { name: 'Volker', exact: true }).click();
    await expect(page.locator('#t-players > .slot').first().locator('.pfchip')).toContainText('Volker');
    const leaveEditor = async (id: string) => {
      if (back === 'button') await page.click(id);
      else {
        // The pointer still rests where the last click landed (the language option, the Edit button). After the
        // list closes, a help "?" can slide under it, and Chromium delivers that hover late, after layout settles.
        // An open help tip takes the Escape by design (help-tip.ts), so park the pointer on the backdrop first.
        await page.mouse.move(0, 0);
        await page.keyboard.press('Escape');
      }
      await expect(page.locator('#m-tour')).toBeVisible();
    };
    await expect(page.locator('#m-title')).toHaveText('Lokales Turnier');
    await page.click('#settings-button');
    await leaveEditor('#m-settings-back');
    await expect(page.locator('#m-title')).toHaveText('Lokales Turnier');
    await page.click('#settings-button');
    const { pickLang } = await import('./settings-lang');
    await pickLang(page, 'English');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await leaveEditor('#m-settings-back');
    await expect(page.locator('#m-title')).toHaveText('Local tournament');
    const profile = page.locator('#t-players > .slot').first();
    await expect(profile.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
    await profile.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('#m-profile')).toBeVisible();
    await leaveEditor('#pf-back');
    await expect(page.locator('#m-title')).toHaveText('Local tournament');
    await page.click('#t-back'); await expect(page.locator('#m-sub')).toBeVisible();
    await page.click('[data-mode="tournament"]');
    await expect(page.locator('#m-title')).toHaveText('Local tournament');
  });
});
