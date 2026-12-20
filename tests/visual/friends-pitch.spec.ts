import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { settleHome } from './menu-entry';
import { BOOT_TIMEOUT_MS, waitForStable } from './wait-for-state';
import { sessionJson, stubApi } from '../support/cloud-api';

/** #2542: the Friends tile of a signed-out player on a build with accounts opens the pitch; pointer, keyboard and pad reach Sign in and Back. */
type PadWindow = Window & { menuPad: { axes: number[]; buttons: { pressed: boolean; value: number }[] } };

async function boot(page: Page, { signedIn = false, cloud = true } = {}) {
  await stubApi(page, { session: signedIn ? sessionJson() : null, rest: 503 });
  await seedPage(page, { preset: PRESETS.player }, () => {
    const pad = { index: 0, mapping: 'standard', connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.assign(window, { menuPad: pad });
    // One tap is one edge: the menu repeats a held direction after 350 ms of performance.now(), so the clock stands still during a tap.
    const realNow = performance.now.bind(performance);
    let frozen: number | null = null, skew = 0;
    performance.now = () => frozen ?? realNow() - skew;
    Object.assign(window, {
      freezeClock: () => { frozen = performance.now(); },
      thawClock: () => { if (frozen !== null) { skew = realNow() - frozen; frozen = null; } },
    });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
  await page.goto(`/${cloud ? 'dist-cloud' : 'dist'}/index.html`);
  await expect(page.locator('#m-playbig')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  // Arrow navigation picks by geometry: wait for the intro animation to stop moving the controls.
  await waitForStable(page, () => [...document.querySelectorAll('#menu button')].map(b => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(); }).join('|'), 'menu layout');
}
async function setPad(page: Page, buttons: number[]) {
  await page.evaluate(buttons => {
    const pad = (window as unknown as PadWindow).menuPad;
    pad.buttons.forEach((b, i) => { b.pressed = buttons.includes(i); b.value = b.pressed ? 1 : 0; });
    return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, buttons);
}
async function tap(page: Page, button: number) {
  await page.evaluate(() => (window as unknown as { freezeClock(): void }).freezeClock());
  try { await setPad(page, [button]); await setPad(page, []); }
  finally { await page.evaluate(() => (window as unknown as { thawClock(): void }).thawClock()); }
}
const A = 0, B = 1, UP = 12, DOWN = 13;
async function focusTile(page: Page) {
  const tile = page.locator('#m-friends1');
  await expect(async () => { await tile.focus(); await expect(tile).toBeFocused({ timeout: 1000 }); }).toPass({ timeout: BOOT_TIMEOUT_MS });
}

test('2542 pointer: the tile opens the pitch, Sign in opens the sign-in, Back returns to the menu @desktop @mobile', async ({ page }) => {
  await boot(page);
  await settleHome(page);
  await page.click('#m-friends1');
  await expect(page.locator('#m-friends')).toBeVisible();
  await expect(page.locator('#fr-body .fr-pitch')).toBeVisible();
  await expect(page.locator('#fr-tabs')).toBeHidden();
  await expect(page.locator('#fr-body .lb-row')).toHaveCount(0);
  await page.click('#fr-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.click('#m-friends1');
  await page.click('#fr-signin');
  await expect(page.locator('#pf-account')).toBeVisible();
});

test('2542 keyboard: Enter on the tile opens the pitch and Tab reaches Sign in and Back @desktop', async ({ page, browserName }) => {
  await boot(page);
  await focusTile(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#fr-body .fr-pitch')).toBeVisible();
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';   // WebKit tabs to buttons only with Alt
  const reached = new Set<string>();
  for (let i = 0; i < 6 && reached.size < 2; i++) {
    await page.keyboard.press(tab);
    const id = await page.evaluate(() => document.activeElement?.id ?? '');
    if (id === 'fr-signin' || id === 'fr-back') reached.add(id);
  }
  expect([...reached].sort()).toEqual(['fr-back', 'fr-signin']);
  await page.locator('#fr-signin').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#pf-account')).toBeVisible();
});

test('2542 keyboard: Back from the pitch returns to the main menu @desktop', async ({ page }) => {
  await boot(page);
  await focusTile(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-friends')).toBeVisible();
  await page.locator('#fr-back').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});

test('2542 pad: A opens the pitch, up and down reach Sign in and Back, B returns @desktop', async ({ page }) => {
  await boot(page);
  await focusTile(page);
  await tap(page, A);
  await expect(page.locator('#fr-body .fr-pitch')).toBeVisible();
  const reached = new Set<string>();
  for (const dir of [UP, DOWN, UP, DOWN]) {
    await tap(page, dir);
    const id = await page.evaluate(() => document.activeElement?.id ?? '');
    if (id === 'fr-signin' || id === 'fr-back') reached.add(id);
  }
  expect([...reached].sort()).toEqual(['fr-back', 'fr-signin']);
  await tap(page, B);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});

test('2542 pad: A on Sign in opens the sign-in @desktop', async ({ page }) => {
  await boot(page);
  await focusTile(page);
  await tap(page, A);
  await expect(page.locator('#fr-body .fr-pitch')).toBeVisible();
  await expect(async () => {
    await tap(page, UP); await tap(page, DOWN);
    await expect(page.locator('#fr-signin')).toBeFocused({ timeout: 500 });
  }).toPass({ timeout: 8000 });
  await tap(page, A);
  await expect(page.locator('#pf-account')).toBeVisible();
});

test('2542 address: /friends opened directly shows the pitch, not the unavailable notice @desktop', async ({ page }) => {
  await stubApi(page, { session: null, rest: 503 });
  await seedPage(page, { preset: PRESETS.player });
  await page.goto('/dist-cloud/index.html#/friends');
  await expect(page.locator('#fr-body .fr-pitch')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', true);
});

test('2542 a signed-in player never sees the pitch, even while the session loads @desktop', async ({ page }) => {
  // The session answer is held back: the card must stay without a pitch meanwhile and show the list once the answer arrives.
  let release: () => void = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await stubApi(page, { session: sessionJson(), rest: 503, answer: async (route, path) => {
    if (path !== '/api/account') return undefined;
    await held;
    return route.fulfill({ json: sessionJson() });
  } });
  await seedPage(page, { preset: PRESETS.player });
  const seen: boolean[] = [];
  await page.exposeFunction('pitchSeen', (v: boolean) => { seen.push(v); });
  await page.addInitScript(() => {
    new MutationObserver(() => { if (document.querySelector('#fr-body .fr-pitch')) (window as unknown as { pitchSeen(v: boolean): void }).pitchSeen(true); }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/dist-cloud/index.html#/friends');
  await expect(page.locator('#m-playbig')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  release();
  await expect(page.locator('#fr-tabs')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  expect(seen).toEqual([]);
});

test('2542 a build without accounts keeps the tile hidden and /friends unavailable @desktop', async ({ page }) => {
  await boot(page, { cloud: false });
  await expect(page.locator('#m-friends1')).toBeHidden();
  await page.goto('/dist/index.html#/friends');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false, { timeout: BOOT_TIMEOUT_MS });
  await expect(page.locator('#m-friends')).toBeHidden();
});
