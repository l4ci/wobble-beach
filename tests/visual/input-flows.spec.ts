import { expect, test, type Locator, type Page } from '@playwright/test';

const BUILD = '/dist/index.html';
const shown = (page: Page, selector: string) => expect(page.locator(selector)).toHaveJSProperty('hidden', false);
const gamepad = (picker: Locator) => picker.getByRole('button', { name: /Gamepad/ });
const touch = (picker: Locator) => picker.getByRole('button', { name: /Touch/ });
async function active(picker: Locator, count: number): Promise<void> {
  await expect(picker.locator('.chip.on')).toHaveCount(count);
  await expect(picker).not.toContainText(/Alle Geräte|All devices/);
}
async function sensitivity(page: Page, root: string, available: boolean): Promise<void> {
  if (available) {
    await expect(page.locator(`#${root}`)).toHaveJSProperty('hidden', false);
    await expect(page.locator(`#${root} input[type=number]`)).toHaveValue('8');
  } else await expect(page.locator(`#${root}`)).toHaveJSProperty('hidden', true);
}

for (const lang of ['de', 'en']) for (const hasTilt of [true, false]) test.describe(`${lang}, sensor ${hasTilt}`, () => {
  test.use({ locale: lang === 'de' ? 'de-DE' : 'en-US' });

  test('input choices follow onboarding, profile, solo match and tournament navigation @mobile', async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript(hasTilt => {
      // Retain coarse-only input options while allowing the phone to open local multiplayer.
      const nativeMatchMedia = window.matchMedia.bind(window);
      window.matchMedia = query => {
        const result = nativeMatchMedia(query);
        if (query === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true });
        return result;
      };
      Object.defineProperty(window, 'DeviceOrientationEvent', { configurable: true, value: hasTilt ? class extends Event {} : undefined });
    }, hasTilt);
    await page.goto(BUILD);
    await shown(page, '#m-onboard');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    const draft = page.locator('#ob-dev');
    await active(draft, 1);
    await expect(touch(draft)).toHaveAttribute('aria-pressed', 'true');
    await expect(draft.getByRole('button', { name: /Neigung|Tilt/ })).toHaveCount(hasTilt ? 1 : 0);
    if (hasTilt) await page.locator('#onboard-tilt input[type=number]').fill('8');
    await gamepad(draft).click(); await active(draft, 2);
    await page.fill('#ob-name', 'Flow profile'); await page.click('#ob-go');
    await page.click('#m-settings1');
    const settings = page.locator('#c-devs');
    await active(settings, 2); await sensitivity(page, 'settings-tilt', hasTilt);
    await page.click('#m-settings-back'); await page.click('#m-profile1');
    await shown(page, '#m-profile');
    await expect(page.locator('#m-profile').getByRole('button', { name: /Gamepad/ })).toHaveCount(0);
    await page.locator('#pf-switch').getByRole('button', { name: /^\+ (Neu|New)$/ }).click();
    await page.click('#pf-back'); await page.click('#m-settings1');
    await active(settings, 1); await expect(touch(settings)).toHaveAttribute('aria-pressed', 'true');
    await sensitivity(page, 'settings-tilt', hasTilt);
    await page.click('#m-settings-back'); await page.click('#m-profile1');
    await page.locator('#pf-switch').getByRole('button', { name: '👤 Flow profile', exact: true }).click();
    await page.click('#pf-back'); await page.click('#m-settings1');
    await active(settings, 2); await sensitivity(page, 'settings-tilt', hasTilt);
    await page.click('#m-settings-back'); await page.click('#m-playbig');
    await page.locator('.modebtn[data-mode="bot"]').click(); await shown(page, '#m-step2');
    const solo = page.locator('#c-dev1');
    await active(solo, 2); await sensitivity(page, 'match-tilt', hasTilt);
    await page.click('#pf-edit1'); await shown(page, '#m-profile'); await page.click('#pf-back');
    await shown(page, '#m-step2'); await active(solo, 2);
    await gamepad(solo).click(); await active(solo, 1);
    await expect(touch(solo)).toHaveAttribute('aria-pressed', 'true');
    await page.click('#m-settings2'); await active(settings, 1);
    await sensitivity(page, 'settings-tilt', hasTilt);
    await page.click('#m-settings-back'); await page.click('#m-back');
    await page.locator('.modebtn[data-mode="tournament"]').click(); await shown(page, '#m-tour');
    await sensitivity(page, 't-setup-tilt', hasTilt);
    const slots = page.locator('#t-players > .slot:not(.add)');
    await expect(slots).toHaveCount(2);
    for (let side = 0; side < 2; side++) {
      const picker = slots.nth(side).locator(':scope > .chips').last();
      await active(picker, 1); await expect(touch(picker)).toHaveClass(/\bon\b/);
      await expect(gamepad(picker)).toHaveCount(1);
    }
    await slots.first().getByRole('button', { name: /Bearbeiten|Edit/, exact: true }).click();
    await shown(page, '#m-profile'); await page.click('#pf-back'); await shown(page, '#m-tour');
    await page.click('#t-start'); await expect(page.locator('#tour')).not.toHaveClass(/\bhidden\b/);
    const left = page.locator('#t-dev-0'), right = page.locator('#t-dev-1');
    await active(left, 1); await active(right, 1);
    await expect(touch(left)).toHaveClass(/\bon\b/); await expect(touch(right)).toHaveClass(/\bon\b/);
    await sensitivity(page, 't-tilt', hasTilt);
    await expect(page.locator('#t-go')).toBeEnabled();
    await gamepad(left).click();
    await expect(page.locator('#t-go')).toBeDisabled();
    await expect(page.locator('#tour').getByRole('status')).toContainText(/gamepad/i);
    await expect(gamepad(left)).toHaveClass(/\bon\b/);
    await expect(touch(right)).toHaveClass(/\bon\b/);
    await touch(left).click();
    await expect(page.locator('#t-go')).toBeEnabled();
    await expect(touch(right)).toHaveClass(/\bon\b/);
    await expect(page.locator('#tour').getByRole('status')).toBeEmpty();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings') ?? '{}').tiltSensitivity)).toBe(hasTilt ? 8 : 5);
  });
});

declare global { interface Window { inputFlowPadCount: number } }
test('two gamepad assignments wait for two connected controllers without reassignment @desktop', async ({ page }) => {
  await page.addInitScript(() => {
    window.inputFlowPadCount = 0;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => Array.from({ length: window.inputFlowPadCount }, (_, index) => ({
      index, connected: true, id: `Flow pad ${index}`, mapping: 'standard', timestamp: 0,
      axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    })) });
  });
  await page.goto(BUILD); await page.fill('#ob-name', 'Controllers'); await page.click('#ob-go');
  await page.click('#m-playbig'); await page.locator('.modebtn[data-mode="2p"]').click();
  await shown(page, '#m-step2');
  const slots = page.locator('#m-slots > .slot');
  const first = slots.nth(0).locator(':scope > .chips').last();
  const second = slots.nth(1).locator(':scope > .chips').last();
  await gamepad(first).click(); await gamepad(second).click();
  await expect(page.locator('#m-play')).toBeDisabled();
  await expect(page.locator('#m-input-conflict')).toHaveAttribute('role', 'status');
  await expect(page.locator('#m-input-conflict')).toContainText(/gamepad/i);
  await page.evaluate(() => { window.inputFlowPadCount = 1; dispatchEvent(new Event('gamepadconnected')); });
  await expect(page.locator('#m-play')).toBeDisabled();
  await expect(gamepad(first)).toHaveClass(/\bon\b/); await expect(gamepad(second)).toHaveClass(/\bon\b/);
  await page.evaluate(() => { window.inputFlowPadCount = 2; dispatchEvent(new Event('gamepadconnected')); });
  await expect(page.locator('#m-play')).toBeEnabled();
  await expect(gamepad(first)).toHaveClass(/\bon\b/); await expect(gamepad(second)).toHaveClass(/\bon\b/);
  await expect(page.locator('#m-input-conflict')).toHaveJSProperty('hidden', true);
});
