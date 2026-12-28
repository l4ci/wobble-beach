import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { expectBooted } from './wait-for-state';
import { sessionJson, stubApi } from '../support/cloud-api';
import { editProfiles } from './seed-save';

const NOW = new Date('2026-11-05T12:00:00');
const CLOCK_HEADROOM_MS = 60 * 60 * 1000;
async function boot(page: Page, options: { cloud?: boolean; signedIn?: boolean; purist?: boolean; xp?: number; games?: number; last?: number; now?: Date } = {}) {
  const { cloud = true, signedIn = false, purist = false, xp = 100, games = 0, last = 0, now = NOW } = options;
  // Install well before NOW: the clock runs in real time until pauseAt, so under load an install at NOW
  // has already passed NOW and pauseAt throws 'Cannot fast-forward to the past'. Pausing at NOW stays a forward jump.
  await page.clock.install({ time: new Date(now.getTime() - CLOCK_HEADROOM_MS) });
  await page.clock.pauseAt(now);
  const preset = editProfiles(PRESETS.player, p => ({ ...p, stats: { xp, games } }));
  await seedPage(page, { preset, missing: 'bv.settings' }, ({ purist, last }) => {
    // Reloads retain the timestamp written by the app.
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    Object.assign(settings, { purist, accountNudgeLastShown: last });
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { purist, last });
  await stubApi(page, { session: signedIn ? sessionJson() : null, rest: 503 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/${cloud ? 'dist-cloud' : 'dist'}/index.html`);
  await expectBooted(page);
  // The page's own fonts load on first use: wait for them so the layout is measured after the late reflow.
  await page.evaluate(() => Promise.all(['500 16px Fredoka', '600 16px Fredoka', '700 16px Fredoka'].map(f => document.fonts.load(f))));
  if (signedIn) await expect(page.locator('#m-profile1')).toHaveClass(/account-warn/);
  await finishAnimations(page);   // the menu's entrance animations move the pill: measure the settled layout
}

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('eligible guest nudge is polite, unfocused, clickable and persisted @desktop @mobile', async ({ page }, info) => {
      await boot(page);
      const bubble = page.locator('#m-account-nudge');
      await expect(bubble).toBeVisible();
      await expect(page.locator('.account-nudge-live')).toHaveAttribute('aria-live', 'polite');
      await expect(bubble).toHaveRole('button');
      await expect(bubble).not.toBeFocused();
      await expect(bubble).toHaveText(locale === 'de-DE' ? 'Bewahre deinen Fortschritt: Erstelle ein Konto!' : 'Keep your progress: create an account!');
      const pill = await page.locator('#m-profile1').boundingBox(), bounds = await bubble.boundingBox();
      expect(bounds!.y).toBeGreaterThanOrEqual(pill!.y + pill!.height);   // the bubble hangs under the profile chip (#1126)
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(info.project.use.viewport!.width);
      await page.screenshot({ path: info.outputPath('account-nudge.png') });
      if (info.project.use.hasTouch) await bubble.tap(); else await bubble.click();
      await expect(page.locator('#m-account')).toBeVisible();
      await expect(bubble).toBeHidden();
      await page.click('#ac-back');
      await expect(bubble).toBeHidden();
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).accountNudgeLastShown)).toBe(NOW.getTime());
      await page.reload();
      await expectBooted(page);
      await expect(bubble).toBeHidden();
    });
  });
}

test('nudge lasts six seconds and never repeats in the page session @desktop @mobile', async ({ page }) => {
  await boot(page, { xp: 0, games: 1 });
  const bubble = page.locator('#m-account-nudge');
  await expect(bubble).toBeVisible();
  await page.clock.runFor(5999);
  await expect(bubble).toBeVisible();
  await page.clock.runFor(1);
  await expect(bubble).toBeHidden();
  await page.clock.fastForward(24 * 60 * 60 * 1000);
  await page.click('#settings-button');
  await page.click('#m-settings-back');
  await expect(bubble).toBeHidden();
});

for (const [name, options] of Object.entries({ signedIn: { signedIn: true }, purist: { purist: true }, disabled: { cloud: false }, noProgress: { xp: 0, games: 0 }, today: { last: NOW.getTime() - 1000 } })) {
  test(`nudge stays hidden: ${name} @desktop @mobile`, async ({ page }) => {
    await boot(page, options);
    await expect(page.locator('#m-account-nudge')).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).accountNudgeLastShown)).toBe(options.last ?? 0);
  });
}

test('outside pointer interaction dismisses the nudge @desktop @mobile', async ({ page }) => {
  await boot(page);
  const bubble = page.locator('#m-account-nudge');
  await expect(bubble).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(bubble).toBeHidden();
});

test('leaving via navigation dismisses the nudge @desktop @mobile', async ({ page }) => {
  await boot(page);
  const bubble = page.locator('#m-account-nudge');
  await expect(bubble).toBeVisible();
  await page.locator('#settings-button').evaluate((button: HTMLButtonElement) => button.click());
  await expect(bubble).toHaveJSProperty('hidden', true);
  await page.click('#m-settings-back');
  await expect(bubble).toBeHidden();
});


test('yesterday is eligible again after reload @desktop @mobile', async ({ page }) => {
  await boot(page, { last: NOW.getTime() - 24 * 60 * 60 * 1000 });
  await expect(page.locator('#m-account-nudge')).toBeVisible();
});

test('ordinary keyboard interaction dismisses the nudge @desktop @mobile', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#m-account-nudge')).toBeVisible();
  await page.keyboard.press('a');
  await expect(page.locator('#m-account-nudge')).toBeHidden();
});

for (const key of ['Enter', 'Space']) {
  test(`Tab reaches the nudge and ${key} opens Account @desktop`, async ({ page, browserName }) => {
    await boot(page);
    const bubble = page.locator('#m-account-nudge');
    await expect(bubble).toBeVisible();
    await page.locator('#m-profile1').focus();
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(bubble).toBeFocused();
    await page.keyboard.press(key);
    await expect(page.locator('#m-account')).toBeVisible();
    await expect(bubble).toBeHidden();
  });
}

for (const [width, height] of [[1280, 800], [375, 667], [320, 568]]) {
  test(`bubble hangs under the pill and clears the quick row, Spielen and the bottom bar at ${width}x${height} @desktop`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    const bubble = page.locator('#m-account-nudge');
    await expect(bubble).toBeVisible();
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const b = await bubble.boundingBox(), pill = await box('#m-profile1');
    expect(b!.y, 'bubble top below pill bottom').toBeGreaterThanOrEqual(pill.y + pill.height);
    expect(b!.x < pill.x + pill.width && pill.x < b!.x + b!.width, 'horizontal overlap with the pill').toBe(true);
    expect(b!.x).toBeGreaterThanOrEqual(0);
    expect(b!.x + b!.width).toBeLessThanOrEqual(width);
    const clear = (o: { x: number; y: number; width: number; height: number }) => b!.x + b!.width <= o.x || o.x + o.width <= b!.x || b!.y + b!.height <= o.y || o.y + o.height <= b!.y;
    for (const selector of ['.home-quick button:visible', '#m-playbig', 'nav.home-nav button:visible']) {
      for (const el of await page.locator(selector).all()) expect(clear((await el.boundingBox())!), `${selector} stays clear of the bubble`).toBe(true);
    }
  });
}

test('Escape dismisses the focused bubble and returns focus to the pill @desktop', async ({ page, browserName }) => {
  await boot(page);
  await expect(page.locator('#m-account-nudge')).toBeVisible();
  await page.locator('#m-profile1').focus();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.locator('#m-account-nudge')).toBeFocused();
  await page.waitForTimeout(100);   // negative, real wait for a real 30 ms timer (nothing observable marks it as done; the elapsed time is the assertion): menu keyboard navigation refocuses the primary 30 ms after Enter; the bubble keeps its focus
  await expect(page.locator('#m-account-nudge')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-account-nudge')).toBeHidden();
  await expect(page.locator('#m-profile1')).toBeFocused();
});

test('the flag of a theme week waits until the hint has gone (#2950) @desktop @mobile', async ({ page }) => {
  await boot(page, { now: new Date('2027-04-22T12:00:00') });
  await expect(page.locator('#m-account-nudge')).toBeVisible();
  await expect(page.locator('#m-week')).toBeHidden();
  await page.clock.runFor(7000);
  await expect(page.locator('#m-account-nudge')).toBeHidden();
  await expect(page.locator('#m-week')).toBeVisible();
});
