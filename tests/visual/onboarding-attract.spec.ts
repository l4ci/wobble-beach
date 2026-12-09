import { dismissFullscreenOffer } from './menu-entry';
import { expect, test, type Page } from '@playwright/test';
import { expectBooted } from './wait-for-state';

test.use({ locale: 'de-DE' });

/** The live session through the debug hook (`?wbdebug=1`, test build). */
async function state(page: Page) {
  return page.evaluate(() => {
    const S = window.__wbDebug!.core!.host.S;
    return { attract: S.attract, mode: S.mode, phase: S.match.phase, frame: S.match.frame, identity: S.matchIdentity,
      bots: S.botIdentities.map(b => b?.name ?? null), recorder: S.replayRecorder !== null };
  });
}
const storage = (page: Page) => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));

test('a scoreless bot match runs behind the onboarding start and login views and writes nothing @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page, '#m-onboard');
  await expect.poll(async () => (await state(page)).attract).toEqual({ prevMode: 'bot' });
  const before = await storage(page);
  const first = await state(page);
  expect(first).toMatchObject({ mode: 'bots', recorder: false });
  expect(first.bots.every(Boolean)).toBe(true);
  await expect.poll(async () => (await state(page)).frame).toBeGreaterThan(first.frame + 30);
  await expect(page.locator('#menubtn')).toBeHidden();

  // Input never reaches the match: Escape opens no pause, keys and the gamepad's pause leave it running.
  // Space goes first, while no button has focus: Escape and the arrows focus "Play now" (Escape after a 30 ms timer),
  // and a Space after that focus clicks the button and leaves the start view (#1483).
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#ob-new')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-pause')).toBeHidden();
  await expect(page.locator('#m-onboard')).toBeVisible();
  expect((await state(page)).phase).not.toBe('paused');

  // The match ends without a result screen and restarts with new random bots.
  await page.evaluate(() => { const m = window.__wbDebug!.core!.host.S.match; m.phase = 'over'; m.autoRestart = 1; });
  await expect.poll(async () => (await state(page)).identity).toBeGreaterThan(first.identity);
  await expect(page.locator('#m-over')).toBeHidden();
  expect((await state(page)).bots).not.toEqual(first.bots);
  expect(await storage(page)).toBe(before);

  await page.click('#ob-login');
  await expect.poll(async () => (await state(page)).frame).toBeGreaterThan((await state(page)).frame);
  expect((await state(page)).attract).not.toBeNull();
  expect(await storage(page)).toBe(before);
});

test('Play now fades to the home scene; Back brings the match back; the profile opens the main menu @desktop', async ({ page }) => {
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page, '#m-onboard');
  await expect.poll(async () => (await state(page)).attract).not.toBeNull();
  await page.click('#ob-new');
  await expect.poll(async () => (await state(page)).phase).toBe('menu');
  expect(await state(page)).toMatchObject({ attract: null, mode: 'bot' });
  await page.click('#ob-back');
  await expect.poll(async () => (await state(page)).attract).not.toBeNull();
  await page.click('#ob-new');
  await expect.poll(async () => (await state(page)).attract).toBeNull();
  await page.click('#ob-go'); await dismissFullscreenOffer(page);
  await expectBooted(page);
  expect(await state(page)).toMatchObject({ attract: null, mode: 'bot', phase: 'menu' });
  expect(await page.evaluate(() => window.__wbDebug!.core!.host.S.profile !== null)).toBe(true);
});
