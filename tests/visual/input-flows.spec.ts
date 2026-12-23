import { expect, test, type Locator, type Page } from '@playwright/test';
import { dropBrowserBlur } from './boot-page';
import { expectBooted } from './wait-for-state';
import { openPlay, pickSetupInput, readSetupInputChoice, setupInputChoice } from './menu-entry';
import { finishOnboarding, onboard } from '../support/onboarding';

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
    await expectBooted(page, '#m-onboard');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await page.click('#ob-new');
    const draft = page.locator('#ob-dev');
    await active(draft, 1);
    await expect(touch(draft)).toHaveAttribute('aria-pressed', 'true');
    await expect(draft.getByRole('button', { name: /Neigung|Tilt/ })).toHaveCount(hasTilt ? 1 : 0);
    await expect(page.locator('#m-onboard .tilt-sensitivity')).toHaveCount(0);
    if (hasTilt) {
      const tilt = draft.getByRole('button', { name: /Neigung|Tilt/ });
      await tilt.tap(); await expect(tilt).toHaveAttribute('aria-pressed', 'true');
      await touch(draft).tap();
    }
    await expect(gamepad(draft)).toBeDisabled(); await active(draft, 1); // listed, but no pad is connected
    await finishOnboarding(page, 'Flow profile');
    await page.click('#settings-button'); await page.click('#settings-tab-input');
    const settings = page.locator('#c-devs');
    await active(settings, 1); await sensitivity(page, 'settings-tilt', false);
    if (hasTilt) {
      await settings.getByRole('button', { name: /Neigung|Tilt/ }).tap();
      await page.locator('#settings-tilt input[type=number]').fill('8');
      await expect(page.locator('#settings-tilt input[type=range]')).toHaveValue('8');
      await expect(page.locator('#settings-tilt')).toBeVisible();
      await touch(settings).tap();
    }
    await page.click('#m-settings-back'); await page.click('#m-profile1'); await page.click('#me-edit');
    await shown(page, '#m-profile');
    await expect(page.locator('#m-profile').getByRole('button', { name: /Gamepad/ })).toHaveCount(0);
    await page.locator('#pf-switch').getByRole('button', { name: /^\+ (Neu|New)$/ }).click();
    await page.click('#pf-back'); await page.click('#me-back'); await page.click('#settings-button'); await page.click('#settings-tab-input');
    await active(settings, 1); await expect(touch(settings)).toHaveAttribute('aria-pressed', 'true');
    await sensitivity(page, 'settings-tilt', false);
    await page.click('#m-settings-back'); await page.click('#m-profile1'); await page.click('#me-edit');
    await page.locator('#pf-switch').getByRole('button', { name: 'Flow profile', exact: true }).click();
    await page.click('#pf-back'); await page.click('#me-back'); await page.click('#settings-button'); await page.click('#settings-tab-input');
    await active(settings, 1); await expect(touch(settings)).toHaveAttribute('aria-pressed', 'true'); await sensitivity(page, 'settings-tilt', false);
    await page.click('#m-settings-back'); await openPlay(page);
    await page.locator('.modebtn[data-mode="bot"]').click(); await shown(page, '#m-step2');
    // vs Bot offers no input or player row: the device comes from the profile settings.
    for (const sel of ['#m-input', '#m-names']) await expect(page.locator(sel)).toBeHidden();
    await page.click('#settings-button'); await page.click('#settings-tab-input'); await active(settings, 1);
    await expect(gamepad(settings)).toBeDisabled();
    await expect(touch(settings)).toHaveAttribute('aria-pressed', 'true');
    await page.click('#m-settings-back'); await shown(page, '#m-step2');
    await page.click('#settings-button'); await page.click('#settings-tab-input'); await active(settings, 1);
    await sensitivity(page, 'settings-tilt', false);
    await page.click('#m-settings-back'); await page.click('#m-back');
    await page.locator('.modebtn[data-mode="tournament"]').click(); await shown(page, '#m-tour');
    await expect(page.locator('#m-tour .tilt-sensitivity')).toHaveCount(0);
    const slots = page.locator('#t-players > .slot:not(.add)');
    await expect(slots).toHaveCount(2);
    for (let side = 0; side < 2; side++) {
      const picker = page.locator(`#t-slot-device-${side}`);
      await expect.poll(() => readSetupInputChoice(picker, /Touch/)).toMatchObject({ selected: true });
      await expect(picker.locator('.chip.on,[role=option][aria-selected=true]')).toHaveCount(1);
      await expect(picker.getByRole('option', { name: /Gamepad/, includeHidden: true }).or(gamepad(picker))).toHaveCount(1);
      // #2457: a tournament match is two people at one device, so the slot offers no Tilt even with a sensor.
      await expect(await setupInputChoice(picker, /Neigung|Tilt/)).toHaveCount(0);
    }
    await slots.first().getByRole('button', { name: /Bearbeiten|Edit/, exact: true }).click();
    await shown(page, '#m-profile'); await page.click('#pf-back'); await shown(page, '#m-tour');
    await page.click('#t-players > .slot.add'); await page.click('#t-start'); await expect(page.locator('#tour')).not.toHaveClass(/\bhidden\b/);
    const left = page.locator('#t-dev-0'), right = page.locator('#t-dev-1');
    await active(left, 1); await active(right, 1);
    await expect(touch(left)).toHaveClass(/\bon\b/); await expect(touch(right)).toHaveClass(/\bon\b/);
    await expect(page.locator('#tour .tilt-sensitivity')).toHaveCount(0);
    // #2457: the pairing offers no Tilt either.
    await expect(left.getByRole('button', { name: /Neigung|Tilt/ })).toHaveCount(0);
    await expect(page.locator('#t-go')).toBeEnabled();
    // No pad is connected: the option is listed but cannot be chosen, so no gamepad conflict can arise.
    await expect(gamepad(left)).toBeDisabled(); await expect(gamepad(right)).toBeDisabled();
    await expect(touch(left)).toHaveClass(/\bon\b/); await expect(touch(right)).toHaveClass(/\bon\b/);
    await expect(page.locator('#tour').getByRole('status')).toBeEmpty();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings') ?? '{}').tiltSensitivity)).toBe(hasTilt ? 8 : 5);
    await expect(page.locator('.tilt-sensitivity')).toHaveCount(1);
    await expect(page.locator('.tilt-sensitivity')).toHaveAttribute('id', 'settings-tilt');
  });
});

declare global { interface Window { inputFlowPadCount: number; inputFlowPressed: number; inputFlowSetFine(value: boolean): void } }
test('local gamepad choices track capacity and block start after disconnection without reassignment @desktop', async ({ page }) => {
  await page.addInitScript(() => {
    window.inputFlowPadCount = 0; window.inputFlowPressed = -1;   // inputFlowPressed: the pad index holding button 0
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => Array.from({ length: window.inputFlowPadCount }, (_, index) => ({
      index, connected: true, id: `Flow pad ${index}`, mapping: 'standard', timestamp: 0,
      axes: [0, 0], buttons: Array.from({ length: 17 }, (_b, button) => ({ pressed: button === 0 && index === window.inputFlowPressed, touched: false, value: 0 })),
    })) });
  });
  await dropBrowserBlur(page);
  await page.goto(BUILD); await onboard(page, 'Controllers');
  await openPlay(page); await page.locator('.modebtn[data-mode="2p"]').click();
  await shown(page, '#m-step2');
  const slots = page.locator('#m-slots > .slot');
  const first = slots.nth(0).locator(':scope > .chips').last();
  const second = slots.nth(1).locator(':scope > .chips').last();
  const padState = (picker: Locator, selected: boolean, disabled: boolean) => expect.poll(() => readSetupInputChoice(picker, /Gamepad/)).toEqual({ selected, disabled });
  await padState(first, false, true); await padState(second, false, true);
  await page.evaluate(() => { window.inputFlowPadCount = 2; dispatchEvent(new Event('gamepadconnected')); });
  await pickSetupInput(first, /Gamepad/); await pickSetupInput(second, /Gamepad/);
  // Two pads claim their sides first (#2571): Play waits and the conflict points to "Choose sides"; the claim runs only after that control is used.
  await expect(page.locator('#m-play')).toBeDisabled();
  await expect(page.locator('#m-pad-claim[data-phase=idle] .pad-claim-start')).toBeVisible();
  await expect(page.locator('#m-input-conflict')).toContainText('Choose sides');
  await page.locator('#m-pad-claim .pad-claim-start').click();
  await expect(page.locator('#m-pad-claim[data-phase=capture] .pad-claim-prompt')).toBeVisible();
  // The claim counts a press only after it saw every button up: let the game loop poll a few frames first.
  await page.evaluate(() => new Promise<void>(done => { let n = 0; const tick = (): void => { if (++n >= 5) done(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); }));
  await page.evaluate(() => { window.inputFlowPressed = 1; });
  await expect(page.locator('#m-play')).toBeEnabled();
  await page.evaluate(() => { window.inputFlowPressed = -1; });
  await expect(page.locator('#m-pad-claim .pad-claim-name').first()).toHaveText('Flow pad 1');
  // The claim is saved (#2572): with one pad gone, Play stays open and the start falls back, so no pad conflict shows.
  await page.evaluate(() => { window.inputFlowPadCount = 1; dispatchEvent(new Event('gamepaddisconnected')); });
  await expect(page.locator('#m-play')).toBeEnabled();
  await expect(page.locator('#m-input-conflict')).toHaveJSProperty('hidden', true);
  await padState(first, true, true); await padState(second, true, true);
  await page.evaluate(() => { window.inputFlowPadCount = 2; dispatchEvent(new Event('gamepadconnected')); });
  await expect(page.locator('#m-play')).toBeEnabled();
  await padState(first, true, false); await padState(second, true, false);
  // With one pad and the assignment changed by hand, the capacity rules hold as before.
  await page.evaluate(() => { window.inputFlowPadCount = 1; dispatchEvent(new Event('gamepaddisconnected')); });
  await pickSetupInput(second, /WASD/);
  await expect(page.locator('#m-play')).toBeEnabled();
  await padState(second, false, true);
  await pickSetupInput(first, /Maus|Mouse/);
  await padState(second, false, false);
  // Both on pads again; hardware can change before its DOM event arrives: the start itself falls back and says so.
  await page.evaluate(() => { window.inputFlowPadCount = 2; dispatchEvent(new Event('gamepadconnected')); });
  await pickSetupInput(first, /Gamepad/); await pickSetupInput(second, /Gamepad/);
  await expect(page.locator('#m-play')).toBeEnabled();
  await page.evaluate(() => { window.inputFlowPadCount = 1; });
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#toast .toast-item')).toHaveCount(1);
  await expect(page.locator('#toast .toast-item')).toContainText(/Flow pad|← ↑ →|WASD/);
});


test('local touch halves remain independently selectable @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(BUILD); await onboard(page, 'Tablet team');
  await openPlay(page); await page.locator('.modebtn[data-mode="2p"]').click();
  const slots = page.locator('#m-slots > .slot');
  for (let side = 0; side < 2; side++) {
    await expect.poll(() => readSetupInputChoice(slots.nth(side), /Touch/)).toEqual({ selected: true, disabled: false });
  }
  await expect(page.locator('#m-play')).toBeEnabled();
  await expect(page.locator('#m-input-conflict')).toBeHidden();
});

test('no available split explains the blocked start beside local input controls @desktop', async ({ page }) => {
  await page.addInitScript(() => {
    const native = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const result = native(query);
      if (query.includes('any-pointer:')) Object.defineProperty(result, 'matches', { value: false });
      return result;
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{ index: 4, connected: true, axes: [0, 0], buttons: [] }] });
  });
  await page.goto(BUILD); await onboard(page, 'One controller');
  await openPlay(page); await page.locator('.modebtn[data-mode="2p"]').click();
  await expect(page.locator('#m-play')).toBeDisabled();
  const explanation = page.locator('#m-step2 > #m-input-conflict');
  await expect(explanation).toBeVisible(); await expect(explanation).not.toBeEmpty();
  const box = await explanation.boundingBox(), setup = await page.locator('#m-step2').boundingBox();   // the card's scrolling content (#1441)
  expect(box!.y).toBeGreaterThanOrEqual(setup!.y);
  expect(box!.x).toBeGreaterThanOrEqual(setup!.x);
  await expect(page.locator('#m-slots')).toHaveAttribute('aria-describedby', 'm-input-conflict');
});


test('local setup revalidates live pointer capability changes @desktop', async ({ page }) => {
  await page.addInitScript(() => {
    const native = window.matchMedia.bind(window), watched: MediaQueryList[] = [];
    let fine = true;
    window.matchMedia = query => {
      const result = native(query);
      if (query === '(any-pointer:fine)') {
        Object.defineProperty(result, 'matches', { get: () => fine }); watched.push(result);
      }
      return result;
    };
    window.inputFlowSetFine = value => { fine = value; for (const m of [...watched]) m.dispatchEvent(new Event('change')); };
  });
  await page.goto(BUILD); await onboard(page, 'Changing hardware');
  await openPlay(page); await page.locator('.modebtn[data-mode="2p"]').click();
  await expect(page.locator('#m-play')).toBeEnabled();
  const selected = await page.locator('#m-slots .chips > .on, #m-slots .dd-val').allTextContents();
  const input = (side: number, name: RegExp) => readSetupInputChoice(page.locator('#m-slots > .slot').nth(side), name);
  await expect.poll(() => input(0, /WASD/)).toEqual({ selected: true, disabled: false });
  await expect.poll(() => input(1, /← ↑ →/)).toEqual({ selected: true, disabled: false });
  await page.evaluate(() => window.inputFlowSetFine(false));
  await expect(page.locator('#m-play')).toBeDisabled();
  await expect(page.locator('#m-step2 > #m-input-conflict')).toBeVisible();
  await expect.poll(() => input(0, /WASD/)).toEqual({ selected: true, disabled: true });
  await expect.poll(() => input(1, /← ↑ →/)).toEqual({ selected: true, disabled: true });
  await page.evaluate(() => window.inputFlowSetFine(true));
  await expect(page.locator('#m-play')).toBeEnabled();
  await expect(page.locator('#m-slots .chips > .on, #m-slots .dd-val')).toHaveText(selected);
  await expect.poll(() => input(0, /WASD/)).toEqual({ selected: true, disabled: false });
  await expect.poll(() => input(1, /← ↑ →/)).toEqual({ selected: true, disabled: false });
});
