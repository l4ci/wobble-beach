import { dismissFullscreenOffer } from './menu-entry';
import { expect, test, type Page } from '@playwright/test';

const BUILD = '/dist/index.html';
const copy = {
  de: { label: 'Neigung neu ausrichten', help: 'Dein aktueller Haltewinkel wird zur neutralen Mitte.', permission: 'Aktiviere zuerst die Neigungssteuerung und erlaube den Sensorzugriff.', done: 'Neigung neu ausgerichtet.' },
  en: { label: 'Recalibrate tilt', help: 'Your current holding angle becomes the neutral center.', permission: 'Enable tilt controls and allow sensor access first.', done: 'Tilt recalibrated.' },
};

const tiltChip = (page: Page) => page.locator('#c-devs').getByRole('button', { name: /Neigung|Tilt/ });

/** Settings shows the tilt rows only while tilt is the selected input, so select it unless the case tests that step. */
async function boot(page: Page, permission: 'granted' | 'needed' | 'denied' | 'absent' = 'granted', selectTilt = permission === 'granted'): Promise<void> {
  await page.addInitScript(permission => {
    class OrientationEvent extends Event {}
    if (permission !== 'granted') Object.assign(OrientationEvent, { requestPermission: async () => permission === 'denied' ? 'denied' : 'granted' });
    Object.defineProperty(window, 'DeviceOrientationEvent', { configurable: true, value: permission === 'absent' ? undefined : OrientationEvent });
  }, permission);
  await page.goto(BUILD + '?wbdebug=1');
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.click('#ob-new'); await page.fill('#ob-name', 'Calibration'); await page.click('#ob-go'); await dismissFullscreenOffer(page);
  await page.click('#settings-button');
  await page.click('#settings-tab-input');
  if (selectTilt) await tiltChip(page).tap();
}

for (const lang of ['de', 'en'] as const) test.describe(`tilt calibration ${lang}`, () => {
  test.use({ locale: lang === 'de' ? 'de-DE' : 'en-US' });

  test('calibration lives beside sensitivity in Settings, with visible localized guidance @mobile', async ({ page }) => {
    await boot(page);
    const action = page.getByRole('button', { name: copy[lang].label, exact: true });
    await expect(action).toBeVisible();
    await expect(action).toBeEnabled();
    await expect(page.locator('#settings-tilt')).toBeVisible();
    await expect(action).toHaveAttribute('type', 'button');
    await expect(action).toHaveAccessibleDescription(copy[lang].help);
    await expect(page.getByText(copy[lang].help, { exact: true })).toBeVisible();
    await expect(page.locator('#tiltcal')).toHaveCount(0);
    await expect(page.locator('#tilthud')).toHaveJSProperty('hidden', true);
    await action.tap();
    await expect(page.locator('#settings-tilt-status')).toHaveText(copy[lang].done);
    // Redrawing clears the feedback so each native keyboard activation must run the action again.
    for (const key of ['Enter', 'Space']) {
      await page.click('#m-settings-back'); await page.click('#settings-button');
      await page.click('#settings-tab-input');
      await expect(page.locator('#settings-tilt-status')).toBeEmpty();
      await action.focus(); await page.keyboard.press(key);
      await expect(page.locator('#settings-tilt-status')).toHaveText(copy[lang].done);
    }
  });

  test('switching input shows and hides the tilt rows immediately @mobile', async ({ page }) => {
    await boot(page);
    await expect(page.locator('#settings-tilt')).toBeVisible();
    await expect(page.locator('#settings-tilt-calibration')).toBeVisible();
    await page.locator('#c-devs').getByRole('button', { name: /Touch/ }).tap();
    await expect(page.locator('#settings-tilt')).toBeHidden();
    await expect(page.locator('#settings-tilt-calibration')).toBeHidden();
  });

  test('sensitivity number sits right of the slider on one line @mobile', async ({ page }) => {
    await boot(page);
    const slider = await page.locator('#settings-tilt-slider').boundingBox();
    const number = await page.locator('#settings-tilt input[type=number]').boundingBox();
    expect(slider && number).toBeTruthy();
    expect(number!.x).toBeGreaterThanOrEqual(slider!.x + slider!.width - 1);
    expect(Math.abs((number!.y + number!.height / 2) - (slider!.y + slider!.height / 2))).toBeLessThan(4);
  });

  for (const permission of ['needed', 'denied', 'absent'] as const) test(`calibration is not actionable when tilt is ${permission} @mobile`, async ({ page }) => {
    await boot(page, permission);
    const action = page.locator('#settings-tilt-calibrate');
    if (permission === 'absent') {
      await expect(page.locator('#settings-tilt-calibration')).toHaveJSProperty('hidden', true);
      await expect(action).not.toBeVisible();
    } else {
      // Tilt is not selected yet: no sensitivity row, no calibration block.
      await expect(page.locator('#settings-tilt')).toHaveJSProperty('hidden', true);
      await expect(page.locator('#settings-tilt-calibration')).toHaveJSProperty('hidden', true);
      await tiltChip(page).tap();
      if (permission === 'denied') {
        // A denied request never commits the selection, so the rows stay hidden.
        await expect(page.locator('#settings-tilt-calibration')).toHaveJSProperty('hidden', true);
      } else {
        await expect(page.locator('#settings-tilt')).toBeVisible();
        await expect(action).toBeEnabled();
        await expect(page.locator('#settings-tilt-permission')).toHaveJSProperty('hidden', true);
      }
    }
  });

  test('native recalibration during a match preserves pause, Back and Resume @mobile', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __preset: object }).__preset = { 'bv.settings': JSON.stringify({ ballChoice: 2 }) };
    });
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    await boot(page);
    await page.click('#m-settings-back'); await page.click('#m-playbig');
    await page.locator('.modebtn[data-mode="bot"]').click(); await page.click('#m-play');
    await page.evaluate(() => window.__tick(220));
    await expect(page.locator('#tilthud')).toHaveJSProperty('hidden', true);
    await expect(page.locator('#help')).toContainText(lang === 'de' ? 'Einstellungen' : 'Settings');
    await expect(page.locator('#help')).not.toContainText('⟲');
    await page.locator('#menubtn').tap();
    await page.evaluate(() => window.__tick(1));
    await page.locator('#p-settings').tap();
    await expect(page.locator('#m-settings')).toBeVisible();
    const paused = await page.evaluate(() => window.__wbDebug!.online.world());
    expect(paused.phase).toBe('paused');
    await page.locator('#settings-tab-input').tap();
    await page.getByRole('button', { name: copy[lang].label, exact: true }).tap();
    await expect(page.locator('#settings-tilt-status')).toHaveText(copy[lang].done);
    await page.evaluate(() => window.__tick(5));
    const held = await page.evaluate(() => window.__wbDebug!.online.world());
    // The sim counts paused ticks, while positions, phase and score remain unchanged.
    expect(held).toEqual({ ...paused, frame: held.frame });
    await page.locator('#m-settings-back').tap();
    await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#p-resume')).toBeVisible();
    await page.locator('#p-resume').tap();
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    expect((await page.evaluate(() => window.__wbDebug!.online.world())).frame).toBe(held.frame);
    await page.evaluate(() => window.__tick(1));
    const angle = (degrees: number) => page.evaluate(degrees => {
      const event = new Event('deviceorientation');
      Object.assign(event, { beta: degrees, gamma: degrees });
      dispatchEvent(event); window.__tick(1);
    }, degrees);
    await angle(0);
    const x = await page.evaluate(() => window.__wbDebug!.online.blobX(0));
    await angle(15);
    expect(await page.evaluate(() => window.__wbDebug!.online.blobX(0))).toBeGreaterThan(x);
    await expect(page.locator('#tiltcal')).toHaveCount(0);
  });
});
