import { clickTile, showTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { openReplayFixture } from './replay-viewer-helpers';
import { replayFixture } from '../support/replay-fixture';
import { stubApi } from '../support/cloud-api';
import { finishAnimations, SCENARIOS } from './scenarios';
import { pickLang } from './settings-lang';
import { openPlay, settleHome, openSetup } from './menu-entry';
import { collectPageErrors } from '../support/page-errors';
import { submitOnboarding } from '../support/onboarding';

async function boot(page: Page, hash = '', lang = 'de') {
  await seedPage(page, { preset: PRESETS.player });
  await page.goto(`/dist/${lang}/index.html${hash}`);
  await finishAnimations(page);
}

test('URL navigation tracer: direct settings, language and browser Back @desktop', async ({ page }) => {
  // This unchanged existing entry is intentionally used to prove the non-root harness remains reloadable.
  await seedPage(page, { preset: PRESETS.player });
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
  await pickLang(page, 'German / Deutsch');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page).toHaveURL(/\/dist\/en\/index.html#\/settings$/);
  await page.goto('/dist/en/#/settings');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await pickLang(page, 'German / Deutsch');
  await expect(page).toHaveURL(/\/dist\/de\/#\/settings$/);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
});

for (const initial of ['en', 'de']) {
  const selected = initial === 'en' ? 'de' : 'en';
  const label = selected === 'de' ? 'German / Deutsch' : 'English';
  test(`URL language selection ${initial} to ${selected} survives browser and screen history @desktop @mobile`, async ({ page }) => {
    await boot(page, '', initial);
    await page.goto(`/dist/${initial}/`);
    await openPlay(page);
    await page.click('#settings-button');
    await pickLang(page, label);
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
    await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
    await page.goto(`/dist/${initial}/?wbdebug=1`);
    await page.evaluate(() => window.__tick(5));
    await settleHome(page);
    await openSetup(page); await page.click('#m-play');
    await page.evaluate(() => { window.__tick(200); window.__wbDebug!.setScore([3, 2]); });
    await page.click('#menubtn');
    await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
    const before = await page.evaluate(() => ({ identity: history.state.wbNav.identity, world: window.__wbDebug!.online.world() }));
    await page.click('#p-settings');
    await pickLang(page, label);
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
  ['/profile', 'm-profile'], ['/profile/new', 'm-newprofile'], ['/me', 'm-me'], ['/quests', 'm-quests-screen'],
  ['/inventory', 'm-inventory'], ['/credits', 'm-credits'], ['/feedback', 'm-feedback'], ['/watch', 'm-replays'],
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
  // #3085: the former address of the achievements opens their tab of Goals.
  await page.goto('/dist/de/#/profile/achievements');
  await expect(page.locator('#goals-tab-ach')).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/#\/quests$/);
  // #670: unknown addresses show the 404 screen and keep the address.
  for (const route of ['/unknown']) {
    await page.goto(`/dist/de/#${route}`);
    await expect(page.locator('#m-notfound')).toHaveJSProperty('hidden', false);
    await expect(page).toHaveURL(new RegExp(`#${route}$`));
  }
  // Ordinary wardrobe links keep Colors; legacy shop links choose the showcase start (#2296).
  await page.goto('/dist/de/#/inventory');
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'color');
  await page.goto('/dist/de/#/shop');
  await expect(page.locator('#m-inventory')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/inventory$/);
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'featured');
  await page.reload();
  await expect(page.locator('#m-inventory')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'color');
  for (const route of ['/admin', '/onboarding']) {
    await page.goto(`/dist/de/#${route}`);
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expect(page).toHaveURL(/\/dist\/de\/$/);
  }
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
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
  await expect(page).toHaveURL(/#\/watch$/);
});

test('URL navigation live match: Back pauses, Stay cancels and Leave returns to setup @desktop', async ({ page }) => {
  await boot(page);
  await settleHome(page);
  await openSetup(page);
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
  await settleHome(page);
  await openSetup(page); await page.click('#m-play');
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
  // The retained destination covers the start menu, which the fullscreen offer waits for: do not settle the offer here.
  await submitOnboarding(page, 'Route Player');
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/#\/play\/local$/);
});


test('URL navigation settings Back restores the result without leaving or resetting it @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.twoPlayers, clock: 'deterministic' });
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
  await settleHome(page);
  await page.locator('#m-playbig').tap(); await (await showTile(page, '.modebtn[data-mode="bot"]')).tap(); await page.locator('#m-play').tap();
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
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await openReplayFixture(page);
  await expect(page).toHaveURL(/#\/replays\/view$/);
  await page.goBack();
  await expect(page.locator('#m-replays')).toBeVisible();
  await expect(page).toHaveURL(/#\/watch$/);
  await page.goForward();
  await expect(page.locator('#m-replays')).toBeVisible();
  await expect(page.locator('#m-replay-viewer')).not.toBeVisible();
  await expect(page).toHaveURL(/#\/watch$/);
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
    await stubApi(page, { rest: 503, answer: (route, path) => {
      if (path === `/api/replays/${token}`) { loads++; return route.fulfill({ status: 200, json: doc }); }
      return undefined;
    } });
    if (!initial) await seedPage(page, { preset: PRESETS.player });
    await page.goto(`/dist-cloud/en/${initial ? `#replay=${token}` : '#/credits'}`);
    if (!initial) {
      await expect(page.locator('#m-credits')).toHaveJSProperty('hidden', false);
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
      await expect(page.locator('#m-credits')).toHaveJSProperty('hidden', false);
    }
  });
}

for (const kind of ['final state', 'rule value'] as const) {
  test(`3152 URL navigation a shared replay with a wrong ${kind} is refused on the home screen @desktop`, async ({ page }) => {
    const { doc } = replayFixture(180);
    const bad = kind === 'final state' ? { ...doc, finalChecksum: (doc.finalChecksum ^ 1) >>> 0 } : { ...doc, rules: { ...doc.rules, custom: { ...doc.rules.custom, on: true, speed: 9 } } };
    await stubApi(page, { answer: (route, path) => path === '/api/replays/wrong' ? route.fulfill({ status: 200, json: bad }) : undefined });
    await seedPage(page, { preset: PRESETS.player });
    await page.goto('/dist-cloud/en/');
    await settleHome(page);
    await page.evaluate(() => { location.hash = 'replay=wrong'; });
    await expect(page.locator('#toast')).toContainText('Replay no longer available');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#m-replay-viewer')).toHaveJSProperty('hidden', true);
    await expect(page).not.toHaveURL(/replays\/view|replay=/);
  });
}

test('URL navigation replay token over a live match uses the existing Leave/Stay transaction @desktop', async ({ page }) => {
  const { doc } = replayFixture(180);
  await stubApi(page, { answer: (route, path) => path === '/api/replays/route-live' ? route.fulfill({ status: 200, json: doc }) : undefined });
  await seedPage(page, { preset: PRESETS.player });
  await page.goto('/dist-cloud/en/');
  await settleHome(page);
  await openSetup(page); await page.click('#m-play');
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
  await stubApi(page);
  await seedPage(page, { preset: PRESETS.player });
  await page.goto('/dist-cloud/en/');
  await settleHome(page);
  await openSetup(page); await page.click('#m-play');
  await page.goBack();
  await expect(page.locator('#navigation-leave')).toBeVisible();
  await page.evaluate(() => { location.hash = 'account-token=new-account-link'; });
  await expect(page.locator('#m-account')).toBeVisible();
  await expect(page.locator('#navigation-leave')).not.toBeVisible();
  expect(page.url()).not.toContain('new-account-link');
});

test('URL navigation opens the /account alias as the Account window and canonicalises the address @desktop', async ({ page }) => {
  await stubApi(page);
  await seedPage(page, { preset: PRESETS.player });
  await page.goto('/dist-cloud/en/#/account');
  await expect(page.locator('#m-account')).toBeVisible();
  await expect(page).toHaveURL(/#\/profile\/account$/);
  await page.evaluate(() => { location.hash = '#/profile'; });
  await expect(page).toHaveURL(/#\/profile$/);
  await expect(page.locator('#pf-name')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/profile\/account$/);
  await expect(page.locator('#m-account')).toBeVisible();
  await page.click('#ac-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});

test('URL navigation combined account and replay tokens keep Account precedence and resume the public viewer @desktop', async ({ page }) => {
  const { doc } = replayFixture(180);
  let loads = 0;
  await stubApi(page, { answer: (route, path) => {
    if (path !== '/api/replays/combined-replay') return undefined;
    loads++;
    return route.fulfill({ status: 200, json: doc });
  } });
  await page.goto('/dist-cloud/en/#account-token=combined-account&replay=combined-replay');
  await expect(page.locator('#m-account')).toBeVisible();
  expect(page.url()).not.toMatch(/combined-account|combined-replay/);
  expect(loads).toBe(0);
  await page.click('#ac-back');
  await expect(page.locator('#m-replay-viewer')).toHaveJSProperty('hidden', false);
  expect(loads).toBe(1);
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toMatch(/combined-account|combined-replay/);
});


test('URL navigation: the former address of the statistics opens My profile (#3076) @desktop @mobile', async ({ page }) => {
  await boot(page);
  await page.goto('/dist/de/#/profile/stats');
  await expect(page.locator('#m-me')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#pf-stats #st-play')).toBeVisible();   // no match yet, so no numbers (#3258)
  await expect(page).toHaveURL(/#\/me$/);
  await page.reload();
  await expect(page.locator('#m-me')).toHaveJSProperty('hidden', false);
  await page.click('#me-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});

test('URL navigation: the own card, its editor and Back through history (#2325 T4, #3076) @desktop @mobile', async ({ page }) => {
  const errors = collectPageErrors(page);
  await boot(page);
  await settleHome(page);
  await page.click('#m-profile1'); await page.click('#pm-me');
  await expect(page).toHaveURL(/#\/me$/);
  await page.click('#me-edit');
  await expect(page).toHaveURL(/#\/profile$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/me$/);
  await expect(page.locator('#m-me')).toHaveJSProperty('hidden', false);
  await page.goForward();
  await expect(page).toHaveURL(/#\/profile$/);
  const length = await page.evaluate(() => history.length);
  await page.click('#pf-back');
  await expect(page).toHaveURL(/#\/me$/);
  await page.click('#me-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  expect(await page.evaluate(() => history.length)).toBe(length);
  await page.click('#m-quests');
  await expect(page).toHaveURL(/#\/quests$/);
  await page.click('#quest-close');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.click('#settings-button');
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  expect(errors).toEqual([]);
});
