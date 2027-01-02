import { seedPage } from './boot-page';
import { expect, test, type Locator, type Page } from '../support/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';
import { openPlay } from './menu-entry';

for (const active of [true, false]) {
  test(`Weekend Bonus built home ${active ? 'active' : 'inactive'} @desktop @mobile`, async ({ page }) => {
    await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
    // test day: the deterministic harness base is a Thursday; only the wall clock moves to Sunday for the active scenario.
    await page.addInitScript(enabled => {
      const original = Date.now;
      Date.now = () => original() + (enabled ? 3 * 86400000 : 0);
    }, active);
    await page.goto('/dist/index.html?wbdebug=1');
    await waitForBuildBoot(page, test.info().timeout);
    await page.evaluate(() => { window.__tick(1); });
    await finishAnimations(page);
    const home = page.locator('#m-step1 .weekend-bonus');
    if (active) await expect(home.locator('.wk-x2, .wk-ribbon')).toHaveText(['×2', 'Weekend']);
    else await expect(home).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`weekend-home-${active}.png`) });
    // The PLAY panel covers the medal and has none of its own (#3084).
    await openPlay(page);
    await expect(page.locator('.weekend-bonus:visible')).toHaveCount(0);
    expect(await page.locator('body').evaluate(el => el.scrollWidth <= innerWidth)).toBe(true);
  });
}

// #1968 AC-2/AC-3: the menu keyboard (the pad's path) reaches the badge from the event entry; Enter opens the details, Back closes them.
test('Weekend Bonus badge: arrow focus, Enter opens, Escape returns the focus @desktop', async ({ page }) => {
  await page.clock.setFixedTime(Date.parse('2026-11-22T12:00:00Z'));
  await seedPage(page, { preset: PRESETS.player });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-playbig')).toBeVisible();
  await finishAnimations(page);
  const badge = page.locator('#m-step1 .weekend-bonus');
  await page.locator('#m-event').focus();
  await page.keyboard.press('ArrowUp');
  await expect(badge).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-step1 .weekend-pop')).toBeVisible();
  await expect(page.locator('#m-step1 .weekend-pop .pclose')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-step1 .weekend-pop')).toHaveCount(0);
  await expect(badge).toBeFocused();
});

/** The built app on a Sunday at `width`x`height`; the medal arrives a moment after the home screen. */
async function openWeekend(page: Page, width: number, height: number): Promise<Locator> {
  await page.clock.setFixedTime(Date.parse('2026-11-22T12:00:00Z'));
  await seedPage(page, { preset: PRESETS.player });
  await page.setViewportSize({ width, height });
  await page.goto('/dist/index.html');
  const medal = page.locator('#m-step1 .weekend-bonus');
  await expect(medal).toBeVisible();
  return medal;
}

// #2992 AC-1: the medal and its place. `side` is the design's place: right of the wobble, and on an upright phone at the right edge,
// over the pencil (`sky`) where there is room for that (#3308).
for (const [width, height, side] of [[390, 844, 'sky'], [320, 568, 'edge'], [844, 390, 'wobble'], [1280, 800, 'wobble']] as const) {
  test(`Weekend medal at ${width}x${height}: factor, star, coin and ribbon in its place @desktop`, async ({ page }) => {
    const medal = await openWeekend(page, width, height);
    await finishAnimations(page);
    await expect(medal.locator('.wk-burst')).toBeVisible();
    await expect(medal.locator('.wk-x2')).toHaveText('×2');
    await expect(medal.locator('.wk-pair svg')).toHaveCount(2);
    await expect(medal.locator('.wk-ribbon')).toHaveText('Weekend');
    const place = await medal.evaluate(el => {
      const m = el.getBoundingClientRect(), row = document.querySelector('.home-quick')!.getBoundingClientRect(), ribbon = el.querySelector('.wk-ribbon')!.getBoundingClientRect();
      return { width: m.width, height: m.height, left: m.left - innerWidth / 2, right: innerWidth - m.right, above: row.top - m.bottom, ribbonRight: innerWidth - ribbon.right };
    });
    expect(Math.min(place.width, place.height), 'touch area').toBeGreaterThanOrEqual(44);
    expect(place.above, 'above the quick row').toBeGreaterThanOrEqual(0);
    if (side === 'sky') expect(await medal.evaluate(el => document.querySelector('#m-figure>span')!.getBoundingClientRect().top - el.getBoundingClientRect().bottom), 'over the pencil').toBeGreaterThanOrEqual(0);
    else expect(place.above).toBeLessThanOrEqual(10);
    expect(place.ribbonRight, 'the ribbon is on the screen').toBeGreaterThanOrEqual(0);
    if (side !== 'wobble') { expect(place.right).toBeGreaterThanOrEqual(8); expect(place.right).toBeLessThanOrEqual(24); }
    else { expect(place.left, 'right of the wobble').toBeGreaterThanOrEqual(55); expect(place.left).toBeLessThanOrEqual(110); }
  });
}

// #2992 AC-3: one calm shine in six seconds; reduced motion has none.
for (const reduced of [false, true]) {
  test(`Weekend medal ${reduced ? 'stands still with reduced motion' : 'shines every six seconds'} @desktop`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const medal = await openWeekend(page, 390, 844);
    const running = await medal.evaluate(el => el.getAnimations({ subtree: true }).map(a => [(a as CSSAnimation).animationName, a.effect!.getComputedTiming().duration]));
    expect(running).toEqual(reduced ? [] : [['wk-shine', 6000]]);
  });
}

// #2992 AC-7: the first load holds only the date check. A medal that did not arrive comes with the next visit of the screen.
test('Weekend medal loads after the home screen and is tried again when its file failed twice @desktop', async ({ page }) => {
  let blocked = true;
  const failed = new Set<string>(), served = new Set<string>();
  // Every file of the medal: its code and, if the build splits them off, its styles.
  await page.route(/weekend-medal-/, route => { (blocked ? failed : served).add(route.request().url()); return blocked ? route.abort() : route.continue(); });
  await page.clock.setFixedTime(Date.parse('2026-11-22T12:00:00Z'));
  await seedPage(page, { preset: PRESETS.player });
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-playbig')).toBeVisible();
  // The build's preload link asks for the first address too. A second address is asked for only after an import was rejected.
  const again = page.waitForEvent('requestfailed', request => /weekend-medal-.*\?/.test(request.url()));
  const visitHome = async () => { await page.click('#settings-button'); await page.click('#m-settings-back'); await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false); };
  await visitHome();
  await again;
  await expect(page.locator('.weekend-bonus')).toHaveCount(0);
  expect(failed.size, 'two addresses failed').toBeGreaterThanOrEqual(2);
  blocked = false;
  await visitHome();
  const medal = page.locator('#m-step1 .weekend-bonus');
  await expect(medal).toBeVisible();
  await expect(medal, 'the medal arrives with its styles').toHaveCSS('position', 'absolute');
  // WebKit keeps the failure of each address, so the third try needs one that never failed.
  expect([...served].some(url => !failed.has(url)), 'a new address after the second failure').toBe(true);
});
