import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { dismissFullscreenOffer, openPlay, settleHome } from './menu-entry';

async function seed(page: Page, offered: boolean) {
  await page.goto('/dist/index.html?wbdebug=1');
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
  await seedPage(page, { preset: PRESETS.player, clear: true, now: true }, ({ offered }) => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    if (offered) settings.fullscreenOffered = true;
    else delete settings.fullscreenOffered;
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { offered });
  await page.reload();
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
}

async function emulateFullscreen(page: Page, supported = true, reject = false) {
  await page.addInitScript(({ supported, reject }) => {
    let active: Element | null = null;
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => supported });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => active });
    Element.prototype.requestFullscreen = function () {
      if (reject) return Promise.reject(new Error('denied'));
      active = this;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
    document.exitFullscreen = () => {
      active = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
  }, { supported, reject });
}

test('fullscreen menu helper waits for the offer decision before continuing @desktop @mobile', async ({ page }) => {
  // Only the helper's DOM boundary: hold the app-owned decision until a later browser frame.
  await page.setContent('<div id="m-step1"></div><dialog id="fullscreen-offer" data-offer-state="pending"><button id="fullscreen-decline">No</button></dialog>');
  let finished = false;
  const waiting = dismissFullscreenOffer(page).then(() => { finished = true; });
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect(finished, 'the helper cannot finish while the offer decision is pending').toBe(false);
  await page.evaluate(() => {
    const dialog = document.querySelector<HTMLDialogElement>('#fullscreen-offer')!;
    document.getElementById('fullscreen-decline')!.addEventListener('click', () => { dialog.close(); dialog.dataset.offerState = 'settled'; });
    dialog.showModal(); dialog.dataset.offerState = 'open';
  });
  await waiting;
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
});

test('fullscreen menu helper waits for the start menu before it reads the offer @desktop @mobile', async ({ page }) => {
  // A slow boot: the start menu is still hidden and the offer does not exist yet (#2459).
  await page.setContent('<div id="m-step1" hidden></div>');
  let finished = false;
  const waiting = dismissFullscreenOffer(page).then(() => { finished = true; });
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect(finished, 'the helper cannot finish while the start menu is hidden').toBe(false);
  await page.evaluate(() => {
    document.getElementById('m-step1')!.hidden = false;
    const dialog = document.createElement('dialog');
    dialog.id = 'fullscreen-offer'; dialog.dataset.offerState = 'open';
    dialog.innerHTML = '<button id="fullscreen-decline">No</button>';
    dialog.querySelector('button')!.addEventListener('click', () => { dialog.close(); dialog.dataset.offerState = 'settled'; });
    document.body.append(dialog); dialog.showModal();
  });
  await waiting;
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
});

test('fullscreen offer appears once, remembers No across reloads and keeps the settings control @desktop @mobile', async ({ page }) => {
  await emulateFullscreen(page);
  await seed(page, false);
  const offer = page.locator('#fullscreen-offer');
  await expect(offer).toBeVisible();
  await expect(page.locator('#fullscreen-decline')).toBeFocused();
  await page.locator('#fullscreen-decline').click();
  await expect(offer).not.toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).fullscreenOffered)).toBe(true);
  for (let visit = 0; visit < 2; visit++) {
    await page.reload();
    await expect(page.locator('#m-playbig')).toBeVisible();
    await expect(offer).not.toBeVisible();
  }
  await page.locator('#settings-button').click();
  await page.locator('#settings-tab-display').click();
  await expect(page.locator('#c-fullscreen [role=switch]')).toBeVisible();
  await expect(page.locator('#c-fullscreen [role=switch]')).toHaveAttribute('aria-checked', 'false');
});

test('fullscreen offer accepts a click and the same settings control exits and follows browser exits @desktop @mobile', async ({ page }) => {
  await emulateFullscreen(page);
  await seed(page, false);
  await page.locator('#fullscreen-accept').click();
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  await page.locator('#settings-button').click();
  await page.locator('#settings-tab-display').click();
  const control = page.locator('#c-fullscreen [role=switch]');
  await expect(control).toHaveCount(1);
  await expect(control).toHaveAttribute('aria-checked', 'true');
  await control.click();
  await expect(control).toHaveAttribute('aria-checked', 'false');
  await control.click();
  await expect(control).toHaveAttribute('aria-checked', 'true');
  await page.evaluate(() => document.exitFullscreen());
  await expect(control).toHaveAttribute('aria-checked', 'false');
});

test('delayed prefixed fullscreen enters and exits without a false failure message @desktop @mobile', async ({ page }) => {
  await page.addInitScript(() => {
    let active: Element | null = null;
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: undefined });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    Object.defineProperty(document, 'webkitFullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'webkitFullscreenElement', { configurable: true, get: () => active });
    Object.defineProperty(HTMLElement.prototype, 'webkitRequestFullscreen', { configurable: true, value(this: HTMLElement) {
      setTimeout(() => { active = this; document.dispatchEvent(new Event('webkitfullscreenchange')); }, 0);
    } });
    Object.defineProperty(document, 'webkitExitFullscreen', { configurable: true, value() {
      setTimeout(() => { active = null; document.dispatchEvent(new Event('webkitfullscreenchange')); }, 0);
    } });
  });
  await seed(page, false);
  await page.locator('#fullscreen-accept').click();
  await page.locator('#settings-button').click();
  await page.locator('#settings-tab-display').click();
  const control = page.locator('#c-fullscreen [role=switch]');
  await expect(control).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#fullscreen-status')).not.toBeVisible();
  await expect(page.locator('#toast')).not.toContainText('Could not change fullscreen');
  await control.click();
  await expect(control).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#fullscreen-status')).not.toBeVisible();
});

test('unsupported page fullscreen shows a remembered one-time hint and the settings hint @desktop @mobile', async ({ page }) => {
  await emulateFullscreen(page, false);
  await seed(page, false);
  await expect(page.locator('#fullscreen-offer')).toBeVisible();
  await expect(page.locator('#fullscreen-offer-body')).toContainText('home screen');
  await expect(page.locator('#fullscreen-accept')).toBeHidden();
  await page.locator('#fullscreen-decline').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).fullscreenOffered)).toBe(true);
  await page.reload();
  await expect(page.locator('#fullscreen-offer')).toHaveAttribute('data-offer-state', 'settled');
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  await page.locator('#settings-button').click();
  await page.locator('#settings-tab-display').click();
  await expect(page.locator('#r-fullscreen')).not.toBeVisible();
  await expect(page.locator('#fullscreen-home-hint')).toBeVisible();
  await expect(page.locator('#fullscreen-home-hint')).toContainText('home screen');
});

for (const mode of ['standalone', 'fullscreen', 'ios-standalone']) {
  for (const supported of [false, true]) test(`fullscreen ${mode} suppresses offer and hint, supported toggle ${supported} @desktop @mobile`, async ({ page }) => {
    await emulateFullscreen(page, supported);
    await page.addInitScript(mode => {
      const native = matchMedia.bind(window);
      window.matchMedia = query => {
        const result = native(query);
        if (query === '(display-mode: standalone)' || query === '(display-mode: fullscreen)') Object.defineProperty(result, 'matches', { value: query === `(display-mode: ${mode})` });
        return result;
      };
      Object.defineProperty(navigator, 'standalone', { configurable: true, value: mode === 'ios-standalone' });
    }, mode);
    await seed(page, false);
    await expect(page.locator('#fullscreen-offer')).toHaveAttribute('data-offer-state', 'settled');
    await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).fullscreenOffered)).toBeUndefined();
    await page.locator('#settings-button').click();
    await page.locator('#settings-tab-display').click();
    await expect(page.locator('#fullscreen-home-hint')).not.toBeVisible();
    if (supported) {
      const control = page.locator('#c-fullscreen [role=switch]');
      await expect(control).toBeVisible();
      await control.click();
      await expect(control).toHaveAttribute('aria-checked', 'true');
    } else await expect(page.locator('#r-fullscreen')).not.toBeVisible();
  });
}

/** The home screen under a closed offer takes input again: the settings gear opens its screen. */
async function expectHomeUsable(page: Page, touch: boolean) {
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#fullscreen-offer')).toHaveAttribute('data-offer-state', 'settled');
  if (touch) await page.locator('#settings-button').tap(); else await page.locator('#settings-button').click();
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
}

// #1722: the offer sits outside the menu, and the touch guard of the game input swallowed its taps.
for (const supported of [true, false]) {
  const variant = supported ? 'offer' : 'home-screen hint';
  const buttons = supported ? ['#fullscreen-decline', '#fullscreen-accept'] : ['#fullscreen-decline'];
  for (const button of buttons) {
    test(`the fullscreen ${variant} closes with a tap or click on ${button} @desktop @mobile`, async ({ page }, info) => {
      const touch = info.project.use.hasTouch === true;
      await emulateFullscreen(page, supported);
      await seed(page, false);
      await expect(page.locator('#fullscreen-offer')).toBeVisible();
      if (touch) await page.locator(button).tap(); else await page.locator(button).click();
      await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
      expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(button === '#fullscreen-accept');
      await expectHomeUsable(page, touch);
    });
    for (const key of ['Enter', 'Space']) test(`the fullscreen ${variant} closes with ${key} on ${button} @desktop @mobile`, async ({ page }, info) => {
      await emulateFullscreen(page, supported);
      await seed(page, false);
      await expect(page.locator('#fullscreen-decline')).toBeFocused();
      // WebKit's Tab skips buttons unless the user turns on full keyboard access; focus the button as the trap would.
      if (button !== '#fullscreen-decline') await page.locator(button).focus();
      await expect(page.locator(button)).toBeFocused();
      await page.keyboard.press(key);
      await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
      await expectHomeUsable(page, info.project.use.hasTouch === true);
    });
  }
  test(`the fullscreen ${variant} closes with Escape @desktop @mobile`, async ({ page }, info) => {
    await emulateFullscreen(page, supported);
    await seed(page, false);
    await expect(page.locator('#fullscreen-offer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
    await expectHomeUsable(page, info.project.use.hasTouch === true);
  });
}

test('a refused fullscreen request from the offer still closes it and leaves the home screen usable @desktop @mobile', async ({ page }, info) => {
  const touch = info.project.use.hasTouch === true;
  await emulateFullscreen(page, true, true);
  await seed(page, false);
  if (touch) await page.locator('#fullscreen-accept').tap(); else await page.locator('#fullscreen-accept').click();
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  await expect(page.locator('#toast')).toContainText(/fullscreen/i);
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
  await expectHomeUsable(page, touch);
});

// #1749: the toast sits outside every UI area, and the touch guard of the game input swallowed the click of its tap.
test('a toast closes with a tap or click @desktop @mobile', async ({ page }, info) => {
  const touch = info.project.use.hasTouch === true;
  await emulateFullscreen(page, true, true);
  await seed(page, false);
  if (touch) await page.locator('#fullscreen-accept').tap(); else await page.locator('#fullscreen-accept').click();
  const item = page.locator('#toast .toast-item');
  await expect(item).toHaveCount(1);
  if (touch) await item.tap(); else await item.click();
  // Well inside TOAST_DURATION_MS (4 s), so the timer cannot close it for the tap.
  await expect(item).toHaveCount(0, { timeout: 1500 });
  await expect(page.locator('#toast')).not.toHaveClass(/show/);
});

test('a refused fullscreen request keeps the control off and usable @desktop @mobile', async ({ page }) => {
  await emulateFullscreen(page, true, true);
  await seed(page, true);
  await page.locator('#settings-button').click();
  await page.locator('#settings-tab-display').click();
  const control = page.locator('#c-fullscreen [role=switch]');
  await control.click();
  await expect(control).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#fullscreen-status')).not.toBeEmpty();
  await expect(control).toBeEnabled();
});

test('fullscreen changes and viewport resizing preserve a paused match and input after Resume @desktop', async ({ page }) => {
  await emulateFullscreen(page);
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
  await page.locator('#settings-button').click();
  await page.locator('#settings-tab-input').click();
  await page.locator('#c-devs').getByRole('button', { name: /WASD/ }).click();
  await page.locator('#m-settings-back').click();
  await openPlay(page);
  await page.locator('[data-mode=bot]').click();
  await page.locator('#m-play').click();
  await page.evaluate(() => window.__tick(200));
  await page.locator('#menubtn').click();
  await finishAnimations(page);
  await page.locator('#p-settings').click();
  await page.locator('#settings-tab-display').click();
  const state = () => page.evaluate(() => { const m = window.__wbDebug!.online.world(); return { phase: m.phase, ball: m.ball, blobs: m.blobs, score: m.score }; });
  const before = await state();
  expect(before.phase).toBe('paused');
  const control = page.locator('#c-fullscreen [role=switch]');
  await control.click();
  await page.setViewportSize({ width: 960, height: 640 });
  await page.evaluate(() => window.__tick(10));
  expect(await state()).toEqual(before);
  await page.evaluate(() => document.exitFullscreen());
  await page.setViewportSize({ width: 1280, height: 800 });
  // WebKit delivers the viewport event after setViewportSize resolves; advance its queued resize frame too.
  await expect.poll(async () => {
    await page.evaluate(() => window.__tick(1));
    const canvas = await page.locator('#c').boundingBox();
    return { width: canvas?.width, height: canvas?.height };
  }).toEqual({ width: 1280, height: 800 });
  expect(await state()).toEqual(before);
  await page.locator('#m-settings-back').click();
  await page.locator('#p-resume').click();
  await page.evaluate(() => window.__tick(120));   // 3, 2, 1 (#2966)
  await page.keyboard.down('d');
  await page.evaluate(() => window.__tick(20));
  await page.keyboard.up('d');
  expect((await state()).blobs[0].x).toBeGreaterThan(before.blobs[0].x);
});

test('native page fullscreen exposes only working settings controls @desktop @mobile', async ({ page }) => {
  await seed(page, true);
  await page.locator('#settings-button').click();
  await page.locator('#settings-tab-display').click();
  const supported = await page.evaluate(() => document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === 'function');
  if (!supported) {
    await expect(page.locator('#r-fullscreen')).not.toBeVisible();
    return;
  }
  await page.locator('#c-fullscreen [role=switch]').click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  await expect(page.locator('#c-fullscreen [role=switch]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#c-fullscreen [role=switch]').click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
});

// #2018, #2160: exercise the real onboarding order, including browsers with only the home-screen hint. The welcome closes
// on its own, the first PLAY starts a match at once, and the offer waits until the player is back from that first match.
for (const [width, height] of [[390, 844], [844, 390]]) for (const supported of [true, false]) {
  test(`onboarding welcome, first match, then fullscreen supported=${supported} at ${width}x${height} @desktop @mobile`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await emulateFullscreen(page, supported);
    await page.clock.install();
    await page.goto('/dist/index.html');
    await page.locator('#boot-loading').waitFor({ state: 'detached' });
    await page.locator('#ob-new').click();
    await page.locator('#ob-name').fill('Beach guest');
    await page.locator('#ob-go').click();
    const welcome = page.locator('#toast .toast-item').filter({ hasText: 'Beach guest' });
    await expect(welcome).toBeVisible();
    await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
    await page.clock.runFor(4500);
    await expect(welcome).toHaveCount(0);
    await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
    await settleHome(page);
    await page.locator('#m-playbig').click();
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#m-sub')).toBeHidden();
    await page.locator('#menubtn').click();
    await page.clock.runFor(1000);
    await page.locator('#p-main').click();
    await page.clock.runFor(1000);
    // The offer opens only on the visible home screen, so it also proves the return from the match.
    await expect(page.locator('#fullscreen-offer')).toBeVisible();
    await page.locator('#fullscreen-decline').click();
    await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
    // Later PLAY presses open the play screen as before.
    await page.locator('#m-playbig').click();
    await expect(page.locator('#m-sub')).toBeVisible();
  });
}
