import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { GROUND } from '../../src/config/constants';
import { PRESETS } from './presets';
import { collectErrors } from '../support/page-errors';
import { waitForBuildBoot } from './wait-for-state';
import { openReplayFixture } from './replay-viewer-helpers';
import { checkReplayControlCenter } from '../support/replay-control-centers';

test.use({ locale: 'de-DE' });

test('visibility icons stay centered in the game when shown and hidden @desktop @mobile', async ({ page }, info) => {
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await openReplayFixture(page);
  await checkReplayControlCenter(page.locator('#replay-hide'), info, 'shown');
  await page.locator('#replay-hide').click();
  await checkReplayControlCenter(page.locator('#replay-show'), info, 'hidden');
});

test('viewer plays through real court, transports, timeline and keyboard persists only the replay counter @desktop @mobile', async ({ page }, info) => {
  const errors = collectErrors(page);
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.evaluate(() => window.__tick(5));
  const snapshot = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => !k.startsWith('bv.replay'))));
  const before = await snapshot();
  await openReplayFixture(page);
  await expect(page.locator('#m-replay-viewer')).toBeVisible();
  await expect(page.locator('#replay-loading')).toBeHidden();
  await expect(page.locator('#replay-toggle')).toHaveText('Pause');
  await page.locator('#replay-toggle').click();
  const timeline = page.locator('#replay-timeline');
  const tick = async () => Number(await timeline.getAttribute('aria-valuenow'));
  const end = Number(await timeline.getAttribute('aria-valuemax'));
  const rect = (await timeline.boundingBox())!;
  await page.mouse.click(rect.x + rect.width * .4, rect.y + rect.height / 2);
  const at40 = await tick();
  // WebKit rounds native pointer coordinates to CSS pixels. The unit seam covers an exact 40%.
  expect(Math.abs(at40 - end * .4)).toBeLessThanOrEqual(Math.ceil(end / rect.width));
  await expect(page.locator('#replay-time')).toHaveText(`0:${String(Math.floor(at40 / 60)).padStart(2, '0')} / 1:00`);
  await page.locator('#replay-backward').click(); expect(await tick()).toBe(at40 - 300);
  await page.locator('#replay-forward').click(); expect(await tick()).toBe(at40);
  await page.keyboard.press('ArrowRight'); expect(await tick()).toBe(at40 + 300);
  await page.keyboard.press('ArrowLeft'); expect(await tick()).toBe(at40);
  await page.keyboard.press('Space'); await page.evaluate(() => window.__tick(60));
  expect(await tick()).toBeGreaterThan(at40);
  await page.keyboard.press('Space'); const paused = await tick(); await page.evaluate(() => window.__tick(60)); expect(await tick()).toBe(paused);
  const forward = page.locator('#replay-forward');
  const box = (await forward.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.evaluate(() => window.__tick(36)); await page.mouse.up(); expect(await tick()).toBeGreaterThan(paused + 300);
  await expect(page.locator('.replay-mark').first()).toHaveAttribute('aria-label', /Sunny|Ocean/);
  await expect(page.locator('#replay-close')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape'); await expect(page.locator('#m-replays')).toBeVisible();
  // Watching counts toward the "replays" achievement: that counter is the only stored change.
  const after = await snapshot();
  const stats = 'bv.stats.prof0001';
  const parse = (raw: string | undefined) => JSON.parse(raw ?? '{}') as { secret?: Record<string, number> } & Record<string, unknown>;
  const was = parse(before[stats]), now = parse(after[stats]);
  expect(now.secret?.replays).toBe((was.secret?.replays ?? 0) + 1);
  const { secret: wasSecret, ...wasRest } = was; const { secret: nowSecret, ...nowRest } = now;
  expect(nowRest).toEqual(wasRest);
  const { replays: _w, ...wasOtherSecrets } = wasSecret ?? {}; const { replays: _n, ...nowOtherSecrets } = nowSecret ?? {};
  expect(nowOtherSecrets).toEqual(wasOtherSecrets);
  const { [stats]: _a, ...afterRest } = after; const { [stats]: _b, ...beforeRest } = before;
  expect(afterRest).toEqual(beforeRest);
  expect(errors).toEqual([]);
});

test('hide controls preserves playback, hidden keys, touch and mouse restore, and re-entry @desktop @mobile', async ({ page }, info) => {
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await openReplayFixture(page);
  const bar = page.locator('#m-replay-viewer .control-bar'), show = page.locator('#replay-show');
  const timeline = page.locator('#replay-timeline'), toggle = page.locator('#replay-toggle');
  const tick = async () => Number(await timeline.getAttribute('aria-valuenow'));
  const end = Number(await timeline.getAttribute('aria-valuemax'));
  const playingAt = await tick();
  await page.locator('#replay-hide').click();
  await expect(bar).toBeHidden(); expect(await tick()).toBe(playingAt);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__tick(60)); expect(await tick()).toBeGreaterThan(playingAt);
  if (info.project.use.hasTouch) await show.tap(); else await show.click();
  await expect(bar).toBeVisible(); await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space'); const pausedAt = await tick();
  await page.keyboard.press('h'); await expect(bar).toBeHidden();
  await show.press('Enter'); await expect(bar).toBeVisible();
  expect(await tick()).toBe(pausedAt); await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('h'); await expect(bar).toBeHidden();
  await page.evaluate(() => window.__tick(60)); expect(await tick()).toBe(pausedAt);
  await page.keyboard.press('Home'); expect(await tick()).toBe(0);
  await page.keyboard.press('ArrowRight'); expect(await tick()).toBe(300);
  await page.keyboard.press('End'); expect(await tick()).toBe(end);
  await page.keyboard.press('ArrowLeft'); expect(await tick()).toBe(end - 300);
  await page.keyboard.press('Space'); await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('h'); await expect(bar).toBeVisible();
  expect(await tick()).toBe(end - 300); await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  // Esc still closes the viewer while the bar, and with it the Back X, is hidden (#2309).
  await page.keyboard.press('h'); await expect(bar).toBeHidden();
  await page.keyboard.press('Escape'); await expect(page.locator('#m-replays')).toBeVisible();
  await page.locator('[data-replay-open]').click();
  await page.evaluate(async () => { for (let n = 0; n < 30; n++) { window.__tick(1); await Promise.resolve(); } });
  await expect(bar).toBeVisible(); await expect(show).toBeHidden();
});

/** Page y of the court's ground line (the sim's GROUND in the shown view) and of the highest pixel the open controls cover. */
const coverage = (page: Page) => page.evaluate(ground => {
  const view = window.__wbDebug!.sceneView();
  const tops = [...document.querySelectorAll('#m-replay-viewer .control-bar, #replay-close')].map(el => el.getBoundingClientRect().top);
  return { ground: view.oy + ground * view.s, top: Math.min(...tops), height: innerHeight - Math.min(...tops) };
}, GROUND);

for (const size of [{ width: 1280, height: 800 }, { width: 844, height: 390 }, { width: 390, height: 844 }]) {
  test(`open replay controls stay below the ground line at ${size.width}x${size.height} @desktop`, async ({ page }, info) => {
    await page.setViewportSize(size);
    await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
    await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
    await openReplayFixture(page);
    await expect(page.locator('#replay-loading')).toBeHidden();
    await expect(page.locator('#replay-close')).toBeInViewport({ ratio: 1 });
    const { ground, top, height } = await coverage(page);
    console.log(`replay controls ${size.width}x${size.height}: ground ${ground.toFixed(1)}, top ${top.toFixed(1)}, covered height ${height.toFixed(1)}`);
    expect(top).toBeGreaterThanOrEqual(ground);
    // Each point mark stays in view on the bar, and a click on it seeks to its point.
    await page.locator('#replay-toggle').click();
    const timeline = page.locator('#replay-timeline'), marks = page.locator('.replay-mark');
    const { width } = (await timeline.boundingBox())!, length = Number(await timeline.getAttribute('aria-valuemax'));
    const count = await marks.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await expect(marks.nth(i)).toBeInViewport({ ratio: 1 });
      const at = Math.round(await marks.nth(i).evaluate(el => parseFloat((el as HTMLElement).style.left) / 100) * length);
      await marks.nth(i).click();
      // One CSS pixel of the pointer's position, plus half a pixel of the mark's centre.
      expect(Math.abs(Number(await timeline.getAttribute('aria-valuenow')) - at)).toBeLessThanOrEqual(Math.ceil(1.5 * length / width));
    }
  });
}

test('pad restores hidden replay controls through its focused show button @desktop', async ({ page }, info) => {
  await page.addInitScript(preset => {
    for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v);
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    Reflect.set(window, 'replayPadButtons', buttons);
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{ index: 0, mapping: 'standard', connected: true, axes: [0, 0], buttons }] });
  }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
  await openReplayFixture(page);
  await page.locator('#replay-hide').focus();
  const tap = async (button = 0) => page.evaluate(button => {
    const buttons = Reflect.get(window, 'replayPadButtons') as { pressed: boolean; value: number }[];
    buttons[button].pressed = true; buttons[button].value = 1; window.__tick(2);
    buttons[button].pressed = false; buttons[button].value = 0; window.__tick(2);
  }, button);
  await tap();
  await expect(page.locator('#replay-show')).toBeVisible();
  await expect(page.locator('#replay-show')).toBeFocused();
  await page.locator('#replay-show').evaluate(el => (el as HTMLElement).blur());
  await tap(13);
  await expect(page.locator('#replay-show')).toBeFocused();
  await tap();
  await expect(page.locator('#m-replay-viewer .control-bar')).toBeVisible();
  await expect(page.locator('#replay-hide')).toBeFocused();
});

test('closing a profile opened from a replay name returns to the paused replay (X, Esc, pad B, Back) @desktop', async ({ page }, info) => {
  // #2373: following a name link left the viewer through the screen-leave table, which disposed the player.
  await page.addInitScript(preset => {
    for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v);
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    Reflect.set(window, 'replayPadButtons', buttons);
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{ index: 0, mapping: 'standard', connected: true, axes: [0, 0], buttons }] });
  }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
  await openReplayFixture(page, { publicIds: ['AbCdEfGhIjKlMnOpQrSt-_', null] });
  const viewer = page.locator('#m-replay-viewer'), profile = page.locator('#m-player'), toggle = page.locator('#replay-toggle');
  const tick = async () => Number(await page.locator('#replay-timeline').getAttribute('aria-valuenow'));
  const tap = async (button: number) => page.evaluate(button => {
    const buttons = Reflect.get(window, 'replayPadButtons') as { pressed: boolean; value: number }[];
    buttons[button].pressed = true; buttons[button].value = 1; window.__tick(2);
    buttons[button].pressed = false; buttons[button].value = 0; window.__tick(2);
  }, button);
  const closers: [string, () => Promise<unknown>][] = [
    ['X', () => page.locator('#pl-back').click()],
    ['Esc', () => page.keyboard.press('Escape')],
    ['pad B', () => tap(1)],
    ['Back', () => page.goBack()],
  ];
  await expect(toggle).toHaveText('Pause');
  for (const [name, close] of closers) {
    // Play on: the link pauses, and the replay must not run on unseen behind the profile.
    if (await toggle.textContent() !== 'Pause') await toggle.click();
    await page.evaluate(() => window.__tick(20));
    const name0 = page.locator('#replay-players a').first();
    await name0.click();
    const at = await tick();
    await expect(profile, name).toBeVisible();
    await expect(page).toHaveURL(/#\/p\/AbCdEfGhIjKlMnOpQrSt-_$/);
    await page.evaluate(() => window.__tick(60));
    await close();
    await expect(viewer, name).toBeVisible();
    await expect(page.locator('#m-replays'), name).toBeHidden();
    await expect(page.locator('.toast-item', { hasText: 'Diese Sitzung ist nicht mehr verfügbar' }), name).toHaveCount(0);
    await expect(toggle, name).toHaveText('Abspielen');
    expect(await tick(), name).toBe(at);
  }
});
