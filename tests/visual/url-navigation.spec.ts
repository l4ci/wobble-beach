import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { openReplayFixture } from './replay-viewer-helpers';
import { replayFixture } from '../support/replay-fixture';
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

for (const initial of ['en', 'de']) {
  const selected = initial === 'en' ? 'de' : 'en';
  const label = selected === 'de' ? 'Deutsch' : 'English';
  test(`URL language selection ${initial} to ${selected} survives browser and screen history @desktop @mobile`, async ({ page }) => {
    await boot(page, '', initial);
    await page.goto(`/dist/${initial}/`);
    await page.click('#m-playbig');
    await page.click('#settings-button');
    await page.locator('#c-lang .chip', { hasText: label }).click();
    await expect(page).toHaveURL(new RegExp(`/dist/${selected}/#/settings$`));
    const length = await page.evaluate(() => history.length);
    for (const [action, route, screen] of [
      ['back', '/play', 'm-sub'], ['back', '', 'm-step1'],
      ['forward', '/play', 'm-sub'], ['forward', '/settings', 'm-settings'],
    ] as const) {
      if (action === 'back') await page.goBack(); else await page.goForward();
      await expect(page.locator('html')).toHaveAttribute('lang', selected);
      await expect(page).toHaveURL(new RegExp(`/dist/${selected}/${route ? `#${route}` : ''}$`));
      await expect(page.locator(`#${screen}`)).toHaveJSProperty('hidden', false);
    }
    await page.click('#m-settings-back');
    await expect(page).toHaveURL(new RegExp(`/dist/${selected}/#/play$`));
    await expect(page.locator('html')).toHaveAttribute('lang', selected);
    expect(await page.evaluate(() => history.length)).toBe(length);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', selected);
    await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
    // Explicit address navigation still chooses the visit language over the
    // persisted choice. Room invitations retain their existing route precedence.
    await page.goto(`/dist/${initial}/#/settings`);
    await expect(page.locator('html')).toHaveAttribute('lang', initial);
    await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
    await page.goto(`/dist/${initial}/?room=K7QD#/settings`);
    await expect(page.locator('html')).toHaveAttribute('lang', initial);
    await expect(page.locator('#m-online-status')).toHaveJSProperty('hidden', false);
    expect(new URL(page.url()).pathname).toBe(`/dist/${initial}/`);
  });

  test(`URL language selection ${initial} to ${selected} retains the paused match @desktop @mobile`, async ({ page }) => {
    await page.addInitScript(preset => { (window as unknown as { __preset: unknown }).__preset = preset; }, PRESETS.player);
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    await page.goto(`/dist/${initial}/?wbdebug=1`);
    await page.evaluate(() => window.__tick(5));
    await page.click('[data-quick="bot"]'); await page.click('#m-play');
    await page.evaluate(() => { window.__tick(200); window.__wbDebug!.setScore([3, 2]); });
    await page.click('#menubtn');
    await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
    const before = await page.evaluate(() => ({ identity: history.state.wbNav.identity, world: window.__wbDebug!.online.world() }));
    await page.click('#p-settings');
    await page.locator('#c-lang .chip', { hasText: label }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', selected);
    await page.click('#m-settings-back');
    await expect(page).toHaveURL(new RegExp(`/dist/${selected}/\\?wbdebug=1#/match/bot/pause$`));
    await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#navigation-leave')).not.toBeVisible();
    await page.evaluate(() => window.__tick(30));
    expect(await page.evaluate(() => ({ identity: history.state.wbNav.identity, world: window.__wbDebug!.online.world() }))).toEqual(before);
  });
}

const stableScreens = [
  ['/play', 'm-sub'], ['/play/bot', 'm-step2'], ['/play/bots', 'm-step2'],
  ['/play/local', 'm-step2'], ['/play/tournament', 'm-tour'], ['/play/online', 'm-online'],
  ['/profile', 'm-profile'], ['/profile/stats', 'm-stats'], ['/profile/achievements', 'm-stats'],
  ['/wardrobe', 'm-inventory'], ['/settings/about', 'm-settings'], ['/replays', 'm-replays'],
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
  // `/inventory` is the old address of the wardrobe: it opens it and the address becomes `/wardrobe`.
  await page.goto('/dist/de/#/inventory');
  await expect(page.locator('#m-inventory')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/wardrobe$/);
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

test('URL navigation structural Back: a deep link steps through its parents @desktop', async ({ page }) => {
  await boot(page, '#/play/online');
  await expect(page.locator('#m-online')).toHaveJSProperty('hidden', false);
  await page.click('#ol-back');
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/play$/);
  await page.click('#m-sub-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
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
  await page.click('#p-settings');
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


for (const initial of [true, false]) {
  test(`URL navigation consumes a public replay token ${initial ? 'before onboarding' : 'on same-tab hashchange'} @desktop`, async ({ page }) => {
    const token = 'route_public_replay_token_0123456789abcdefghi';
    const { doc } = replayFixture(180);
    let loads = 0;
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === `/api/replays/${token}`) { loads++; return route.fulfill({ status: 200, json: doc }); }
      return route.fulfill({ status: path === '/api/account' ? 401 : 503, json: {} });
    });
    if (!initial) await page.addInitScript(preset => {
      for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v);
    }, PRESETS.player);
    await page.goto(`/dist-cloud/en/${initial ? `#replay=${token}` : '#/settings/about'}`);
    if (!initial) {
      await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
      await page.evaluate(token => { location.hash = `replay=${token}`; }, token);
    }
    await expect(page.locator('#m-replay-viewer')).toHaveJSProperty('hidden', false);
    await expect(page).toHaveURL(/#\/replays\/view$/);
    expect(page.url()).not.toContain(token);
    expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(token);
    expect(loads).toBe(1);
    if (initial) {
      await page.click('#replay-close');
      await expect(page.locator('#m-replays')).toHaveJSProperty('hidden', false);
      await page.click('#m-replays-back');
      await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
    } else {
      await page.goBack();
      await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
    }
  });
}

test('URL navigation replay token over a live match uses the existing Leave/Stay transaction @desktop', async ({ page }) => {
  const { doc } = replayFixture(180);
  await page.route('**/api/**', route => route.fulfill({
    status: new URL(route.request().url()).pathname === '/api/replays/route-live' ? 200 : 401,
    json: new URL(route.request().url()).pathname === '/api/replays/route-live' ? doc : {},
  }));
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.goto('/dist-cloud/en/');
  await page.click('[data-quick="bot"]'); await page.click('#m-play');
  await page.evaluate(() => { location.hash = 'replay=route-live'; });
  await expect(page.locator('#navigation-leave')).toBeVisible();
  expect(page.url()).not.toContain('route-live');
  await page.click('#navigation-stay');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-replay-viewer')).toHaveJSProperty('hidden', true);
  await page.evaluate(() => { location.hash = 'replay=route-live'; });
  await expect(page.locator('#navigation-leave')).toBeVisible();
  await page.click('#navigation-confirm-leave');
  await expect(page.locator('#m-replay-viewer')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/replays\/view$/);
});

test('URL navigation account token supersedes a pending Leave/Stay choice @desktop', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 401, json: {} }));
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.goto('/dist-cloud/en/');
  await page.click('[data-quick="bot"]'); await page.click('#m-play');
  await page.goBack();
  await expect(page.locator('#navigation-leave')).toBeVisible();
  await page.evaluate(() => { location.hash = 'account-token=new-account-link'; });
  await expect(page.locator('#pf-account')).toBeVisible();
  await expect(page.locator('#navigation-leave')).not.toBeVisible();
  expect(page.url()).not.toContain('new-account-link');
});

test('URL navigation opens the /account alias on the Konto tab and canonicalises the address @desktop', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 401, json: {} }));
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.goto('/dist-cloud/en/#/account');
  await expect(page.locator('#pf-account')).toBeVisible();
  await expect(page.locator('#pf-tab-account')).toHaveAttribute('aria-selected', 'true');   // the tab row atom (#532) marks the active tab with aria-selected, not class on
  await expect(page).toHaveURL(/#\/profile\/account$/);
  await page.click('#pf-tab-settings');
  await expect(page).toHaveURL(/#\/profile$/);
  await expect(page.locator('#pf-name')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/profile\/account$/);
  await expect(page.locator('#pf-account')).toBeVisible();
  await page.click('#pf-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});

test('URL navigation combined account and replay tokens keep Account precedence and resume the public viewer @desktop', async ({ page }) => {
  const { doc } = replayFixture(180);
  let loads = 0;
  await page.route('**/api/**', route => {
    const shared = new URL(route.request().url()).pathname === '/api/replays/combined-replay';
    if (shared) loads++;
    return route.fulfill({ status: shared ? 200 : 401, json: shared ? doc : {} });
  });
  await page.goto('/dist-cloud/en/#account-token=combined-account&replay=combined-replay');
  await expect(page.locator('#pf-account')).toBeVisible();
  expect(page.url()).not.toMatch(/combined-account|combined-replay/);
  expect(loads).toBe(0);
  await page.click('#pf-back');
  await expect(page.locator('#m-replay-viewer')).toHaveJSProperty('hidden', false);
  expect(loads).toBe(1);
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toMatch(/combined-account|combined-replay/);
});


test('URL navigation profile Back skips sibling tabs and leaves through the original screen @desktop @mobile', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await boot(page);
  await page.click('#m-profile1');
  await page.fill('#pf-name', 'Edited');
  await page.click('#pf-stats-open');
  await page.click('#st-tabs [data-tab="ach"]');
  await expect(page).toHaveURL(/#\/profile\/achievements$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/profile\/stats$/);
  await page.goForward();
  await expect(page).toHaveURL(/#\/profile\/achievements$/);
  const length = await page.evaluate(() => history.length);
  await page.click('#st-back');
  await expect(page).toHaveURL(/#\/profile$/);
  await expect(page.locator('#pf-name')).toBeVisible();
  await expect(page.locator('#pf-name')).toHaveValue('Edited');
  expect(await page.evaluate(() => history.length)).toBe(length);
  await page.click('#pf-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.click('#settings-button');
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  expect(errors).toEqual([]);
});
