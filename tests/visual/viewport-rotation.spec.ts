import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { dismissFullscreenOffer, openPlay } from './menu-entry';
import { expect, test, type Page } from '../support/test';

// A controlled VisualViewport event stream isolates toolbar/keyboard/rotation ordering.
// This is not a claim to emulate physical iOS Chrome browser chrome.
async function boot(page: Page, controlled = true) {
  // The frozen clock uses a constant RNG; pin the ball to avoid the random re-pick loop.
  await seedPage(page, { preset: { 'bv.settings': JSON.stringify({ ballChoice: 2 }) } }, () => {
    class Orientation extends Event { static requestPermission() { return Promise.resolve('granted'); } }
    Object.defineProperty(window, 'DeviceOrientationEvent', { value: Orientation, configurable: true });
  });
  if (controlled) await page.addInitScript(({ width, height }) => {
    const viewport = new EventTarget();
    Object.assign(viewport, { width, height, offsetLeft: 0, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
  }, page.viewportSize()!);
  await page.goto('/dist/index.html?wbdebug=1');
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.locator('#ob-new').click();
  await page.locator('#ob-name').fill('Rotation draft');
}
async function viewport(page: Page, width: number, height: number, left = 0, top = 0, event = 'resize') {
  await page.evaluate(({ width, height, left, top, event }) => {
    Object.assign(window.visualViewport!, { width, height, offsetLeft: left, offsetTop: top });
    window.visualViewport!.dispatchEvent(new Event(event));
  }, { width, height, left, top, event });
}
async function geometry(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#c')!;
    const r = c.getBoundingClientRect();
    const v = window.visualViewport!;
    return { canvas: [r.x, r.y, r.width, r.height], visible: [v.offsetLeft, v.offsetTop, v.width, v.height],
      bitmap: [c.width, c.height], scroll: [scrollX, scrollY], menu: document.querySelector('#menu')!.getBoundingClientRect().toJSON() };
  });
}
async function fits(page: Page) {
  await expect.poll(async () => { const g = await geometry(page); return Math.max(...g.canvas.map((v, i) => Math.abs(v - g.visible[i]))); }).toBeLessThan(0.1);
}

test('visual viewport events recover the canvas, menu and draft without window.resize @mobile', async ({ page }) => {
  await boot(page);
  const initial = page.viewportSize()!;
  for (const size of [[initial.width, initial.height - 120, 0, 48], [initial.height, initial.width - 90, 7, 24], [initial.width, initial.height - 60, 0, 0]]) {
    await viewport(page, ...size as [number, number, number, number]);
    await fits(page);
    const g = await geometry(page);
    expect([g.menu.x, g.menu.y, g.menu.width, g.menu.height]).toEqual(g.visible);
    await expect(page.locator('#ob-name')).toHaveValue('Rotation draft');
  }
  await viewport(page, initial.width, initial.height - 60, 0, 32, 'scroll');
  await fits(page);
});

test('native mobile visual viewport scale updates canvas independently of layout viewport @mobile', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP can drive a native mobile visual viewport only in Chromium; iOS hardware remains separate.');
  // Let the browser apply a real scale change for this fault injection. The shipped
  // viewport meta blocks pinch zoom in Chromium; this does not reproduce an iOS toolbar.
  await page.route('**/dist/index.html?wbdebug=1', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('maximum-scale=1, user-scalable=no', 'minimum-scale=0.1, maximum-scale=5, user-scalable=yes') });
  });
  await boot(page, false);
  await page.locator('#ob-name').blur();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.25 });
  await expect.poll(() => page.evaluate(() => visualViewport!.scale)).toBe(1.25);
  await fits(page);
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  await fits(page);
  await expect(page.locator('#ob-name')).toHaveValue('Rotation draft');
});

test('repeated mobile rotation keeps a tilt match, score and native tap coordinates @mobile', async ({ page }) => {
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await boot(page, false);
  await page.locator('#ob-dev').getByRole('button', { name: /Tilt|Neigung/ }).click();
  await page.locator('#ob-go').click(); await dismissFullscreenOffer(page);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.locator('#m-play').click();
  await page.evaluate(() => { window.__tick(200); window.__wbDebug!.setScore([3, 2]); });
  const sizes = [{ width: 844, height: 390 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 390, height: 844 }];
  for (const size of sizes) {
    await page.setViewportSize(size);
    await expect.poll(async () => {
      await page.evaluate(() => window.__tick(1));
      const g = await geometry(page); return g.canvas.map((v, i) => Math.round(100 * Math.abs(v - g.visible[i])) / 100);
    }).toEqual([0, 0, 0, 0]);
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#tiltcal')).toHaveCount(0);
    expect(await page.evaluate(() => window.__wbDebug!.online.world().score)).toEqual([3, 2]);
    const neutral = await page.evaluate(() => {
      const emit = (angle: number) => dispatchEvent(Object.assign(new Event('deviceorientation'), { beta: angle, gamma: angle }));
      emit(20); window.__tick(1);
      const x = window.__wbDebug!.online.blobX(0);
      emit(35); window.__tick(5);
      return { x, moved: window.__wbDebug!.online.blobX(0) };
    });
    expect(neutral.moved).toBeGreaterThan(neutral.x);
  }
  const before = await page.evaluate(() => window.__wbDebug!.online.blobY(0));
  await page.touchscreen.tap(290, 580);
  await page.evaluate(() => window.__tick(2));
  expect(await page.evaluate(() => window.__wbDebug!.online.blobY(0))).toBeLessThan(before);
  await page.locator('#menubtn').tap();
  expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).toBe('paused');
  await page.locator('#p-settings').tap();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => window.__tick(2));
  await page.locator('#m-settings-back').tap();
  await page.locator('#p-resume').tap();
  expect(await page.evaluate(() => window.__wbDebug!.online.world().score)).toEqual([3, 2]);
  expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).not.toBe('paused');
});

test('offset viewport keeps native controls and touch effects aligned @mobile', async ({ page }) => {
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await boot(page);
  await page.locator('#ob-go').click(); await dismissFullscreenOffer(page);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.locator('#m-play').click();
  await viewport(page, 320, 600, 24, 60);
  await page.evaluate(() => window.__tick(200));
  await fits(page);
  // Native touch on the jump button must jump, at its drawn location (#3247: only on a control).
  const before = await page.evaluate(() => window.__wbDebug!.online.blobY(0));
  const jump = (await page.locator('#jumpbtn').boundingBox())!, x = Math.round(jump.x + jump.width / 2), y = Math.round(jump.y + jump.height / 2);
  await page.touchscreen.tap(x, y);
  await page.evaluate(() => window.__tick(2));
  expect(await page.evaluate(() => window.__wbDebug!.online.blobY(0))).toBeLessThan(before);
  const effect = await page.locator('.jumpfx').last().boundingBox();
  expect(effect).not.toBeNull();
  expect(effect!.x + effect!.width / 2).toBeCloseTo(x + 3, 0); // 3px border around the 90px effect
  expect(effect!.y + effect!.height / 2).toBeCloseTo(y + 3, 0);
  const menu = await page.locator('#menubtn').boundingBox();
  // The cog is hidden in a match; the single menu button takes its corner.
  await expect(page.locator('#settings-button')).toBeHidden();
  expect(menu!.x + menu!.width).toBeCloseTo(332, 1);
  expect(menu!.y).toBeCloseTo(72, 1);
  await page.locator('#menubtn').tap();
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-resume')).toBeVisible();
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
});

test('native mobile card scrolling stays inside the app @mobile', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native swipe injection uses Chromium CDP; WebKit card bounds and input are covered separately.');
  // 450 px high: without the onboarding developer note (#2163) the profile form overflows a 500 px card by only 15 px.
  await page.setViewportSize({ width: 390, height: 450 });
  await boot(page, false);
  const card = page.locator('#cardwrap > .cv:not([hidden])');   // the card scrolls inside the panel
  expect(await card.evaluate(e => e.scrollHeight > e.clientHeight)).toBe(true);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 340, y: 375 }] });
  for (let y = 355; y >= 195; y -= 20) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 340, y }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => card.evaluate(e => e.scrollTop)).toBeGreaterThan(20);
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
  await expect(page.locator('#ob-name')).toHaveValue('Rotation draft');
});

test('landscape toolbar viewport keeps every pause action reachable @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await boot(page);
  await page.locator('#ob-go').click(); await dismissFullscreenOffer(page);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.locator('#m-play').click();
  await page.evaluate(() => window.__tick(200));
  await viewport(page, 844, 240, 0, 40);
  await page.evaluate(() => window.__tick(2));
  await fits(page);
  await page.locator('#menubtn').tap();
  for (const id of ['p-close', 'p-settings', 'p-stats', 'p-quests', 'p-main', 'p-resume']) {
    // Scroll only the board body (#1204: X and footer stay put): scrollIntoView could move
    // overflow:hidden ancestors programmatically and hide an action that a real touch user cannot reach.
    await page.locator('#m-pause .board-body').evaluate((el, buttonId) => {
      const target = document.getElementById(buttonId)!;
      if (target.closest('.pause-actions')) el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
    }, id);
    const box = await page.locator('#' + id).boundingBox();
    expect(box!.y, id + ' top').toBeGreaterThanOrEqual(39.5);
    expect(box!.y + box!.height, id + ' bottom').toBeLessThanOrEqual(280.5);
  }
  await page.locator('#p-settings').tap();
  await expect(page.locator('#m-settings')).toBeVisible();
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
});
