import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { openReplayFixture } from './replay-viewer-helpers';
import { finishAnimations, SCENARIOS } from './scenarios';

async function boot(page: Page, hash = '', lang = 'de') {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.goto(`/dist/${lang}/index.html${hash}`);
  await finishAnimations(page);
}

test('URL navigation tracer: direct settings, language and browser Back @desktop', async ({ page }) => {
  // This unchanged existing entry is intentionally used to prove the non-root harness remains reloadable.
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.goto('/dist/index.html#/settings');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/\/dist\/index.html#\/settings$/);
  await page.reload();
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await page.click('#m-settings-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.click('#settings-button');
  await expect(page).toHaveURL(/#\/settings$/);
  await page.goBack();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.goForward();
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
});

test('URL navigation tracer: localized entries retain destination when selecting language @desktop', async ({ page }) => {
  await boot(page, '#/settings', 'en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  // index.html entry paths stay stable through selector changes and reload.
  await page.locator('#c-lang .chip', { hasText: 'Deutsch' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page).toHaveURL(/\/dist\/en\/index.html#\/settings$/);
  await page.goto('/dist/en/#/settings');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('#c-lang .chip', { hasText: 'Deutsch' }).click();
  await expect(page).toHaveURL(/\/dist\/de\/#\/settings$/);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
});

const stableScreens = [
  ['/play', 'm-sub'], ['/play/bot', 'm-step2'], ['/play/bots', 'm-step2'],
  ['/play/local', 'm-step2'], ['/play/tournament', 'm-tour'], ['/play/online', 'm-online'],
  ['/profile', 'm-profile'], ['/profile/stats', 'm-profile'], ['/profile/achievements', 'm-profile'],
  ['/inventory', 'm-inventory'], ['/credits', 'm-credits'], ['/replays', 'm-replays'],
] as const;

test('URL navigation stable destinations: direct, reload, guarded fallbacks and history @desktop', async ({ page }) => {
  await boot(page);
  for (const [route, screen] of stableScreens) {
    await page.goto(`/dist/de/#${route}`);
    await expect(page.locator(`#${screen}`)).toHaveJSProperty('hidden', false);
    await expect(page).toHaveURL(new RegExp(`#${route}$`));
    await page.reload();
    await expect(page.locator(`#${screen}`)).toHaveJSProperty('hidden', false);
  }
  for (const route of ['/shop', '/unknown', '/admin', '/onboarding']) {
    await page.goto(`/dist/de/#${route}`);
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expect(page).toHaveURL(/\/dist\/de\/$/);
  }
  await page.click('#m-playbig');
  await page.click('[data-mode="bot"]');
  await expect(page).toHaveURL(/#\/play\/bot$/);
  await page.goBack();
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
  await page.goForward();
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  await page.click('#m-back');
  await expect(page).toHaveURL(/#\/play$/);
});

test('URL navigation stateful replay viewer falls back to the library on fresh load @desktop', async ({ page }) => {
  await boot(page, '#/replays/view');
  await expect(page.locator('#m-replays')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/replays$/);
});

test('URL navigation live match: Back pauses, Stay cancels and Leave returns to setup @desktop', async ({ page }) => {
  await boot(page);
  await page.click('[data-quick="bot"]');
  await page.click('#m-play');
  await expect(page).toHaveURL(/#\/match\/bot$/);
  await page.goBack();
  await expect(page.locator('#navigation-leave')).toBeVisible();
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await page.click('#navigation-stay');
  await expect(page.locator('#navigation-leave')).not.toBeVisible();
  await expect(page).toHaveURL(/#\/match\/bot\/pause$/);
  await page.goBack();
  await page.click('#navigation-confirm-leave');
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/play\/bot$/);
  await page.goForward();
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/play\/bot$/);
});

test('URL navigation settings Back restores a paused match and tournament without Leave/Stay @desktop', async ({ page }) => {
  await boot(page);
  await page.click('[data-quick="bot"]'); await page.click('#m-play');
  await page.click('#menubtn');
  await expect(page).toHaveURL(/#\/match\/bot\/pause$/);
  await page.click('#settings-button');
  await expect(page).toHaveURL(/#\/settings$/);
  await page.goBack();
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#navigation-leave')).not.toBeVisible();
  await page.click('#p-main');
  await page.goto('/dist/de/#/play/tournament');
  await page.click('#t-players .add');
  await page.click('#t-start');
  await expect(page.locator('#tour')).not.toHaveClass(/hidden/);
  await expect(page).toHaveURL(/#\/tournament$/);
  await page.click('#settings-button');
  await page.goBack();
  await expect(page.locator('#tour')).not.toHaveClass(/hidden/);
  await expect(page.locator('#navigation-leave')).not.toBeVisible();
  await expect(page).toHaveURL(/#\/tournament$/);
});

test('URL navigation retains a setup destination through onboarding @desktop', async ({ page }) => {
  await page.goto('/dist/en/#/play/local');
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
  await page.fill('#ob-name', 'Route Player');
  await page.click('#ob-go');
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/play\/local$/);
});


test('URL navigation settings Back restores the result without leaving or resetting it @desktop', async ({ page }) => {
  await page.addInitScript(preset => { (window as unknown as { __preset: unknown }).__preset = preset; }, PRESETS.twoPlayers);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await SCENARIOS.find(s => s.name === 'game-over-mobile')!.run(page);
  const before = await page.evaluate(() => window.__wbDebug!.online.world().score);
  await page.click('#settings-button');
  await expect(page).toHaveURL(/#\/settings$/);
  await page.goBack();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#gameover')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#navigation-leave')).not.toBeVisible();
  expect(await page.evaluate(() => window.__wbDebug!.online.world().score)).toEqual(before);
});

test('URL navigation Leave and Stay accept native touch @mobile', async ({ page }) => {
  await boot(page);
  await page.locator('[data-quick="bot"]').tap(); await page.locator('#m-play').tap();
  await expect(page).toHaveURL(/#\/match\/bot$/);
  await page.goBack();
  await expect(page.locator('#navigation-leave')).toBeVisible();
  await page.locator('#navigation-stay').tap();
  await expect(page).toHaveURL(/#\/match\/bot\/pause$/);
  await page.goBack();
  await page.locator('#navigation-confirm-leave').tap();
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
});


test('URL navigation replay viewer Back disposes playback and Forward falls back to the library @desktop', async ({ page }) => {
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await openReplayFixture(page);
  await expect(page).toHaveURL(/#\/replays\/view$/);
  await page.goBack();
  await expect(page.locator('#m-replays')).toBeVisible();
  await expect(page).toHaveURL(/#\/replays$/);
  await page.goForward();
  await expect(page.locator('#m-replays')).toBeVisible();
  await expect(page.locator('#m-replay-viewer')).not.toBeVisible();
  await expect(page).toHaveURL(/#\/replays$/);
});

test('URL navigation local setup on a phone keeps the device explanation and opens mode selection @mobile', async ({ page }) => {
  await boot(page, '#/play/local', 'en');
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.locator('#toast')).toContainText(/gamepad|keyboard/i);
});
