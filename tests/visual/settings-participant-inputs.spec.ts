import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';

for (const mode of ['2p', 'tournament'] as const) test(`paused ${mode} participant inputs still control their own player through Settings @desktop`, async ({ page }) => {
  await page.addInitScript(preset => { (window as unknown as { __preset: unknown }).__preset = preset; }, mode === '2p' ? PRESETS.twoPlayers : PRESETS.tournament);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await openPlay(page); await page.click(`[data-mode="${mode}"]`);
  if (mode === '2p') {
    for (const [side, label] of ['Maus|Mouse', '← ↑ →'].entries()) {
      await page.locator('#m-slots > .slot').nth(side).locator(':scope > .chips').last().getByRole('button', { name: new RegExp(label) }).click();
    }
    await page.click('#m-play');
  } else {
    await page.click('#t-start');
    await page.locator('#t-dev-0').getByRole('button', { name: /Maus|Mouse/ }).click();
    await page.locator('#t-dev-1').getByRole('button', { name: /← ↑ →/ }).click();
    await page.click('#t-go');
  }
  await page.evaluate(() => window.__tick(250));
  await page.keyboard.press('Escape'); await finishAnimations(page);
  const names = await page.locator('#p-overview strong').allTextContents();
  await page.click('#p-settings');
  await expect(page.locator('#l-settings-dev1')).toHaveText(names[0]);
  await expect(page.locator('#l-settings-dev2')).toHaveText(names[1]);
  await expect(page.locator('#r-settings-device')).toBeHidden();
  await expect(page.locator('#c-settings-dev2').getByRole('button', { name: /Maus|Mouse/ })).toBeDisabled();
  await page.locator('#c-settings-dev2').getByRole('button', { name: /WASD/ }).click();
  await expect(page.locator('#c-settings-dev2').getByRole('button', { name: /WASD/ })).toHaveClass(/\bon\b/);
  await expect(page.locator('#c-settings-dev1').getByRole('button', { name: /Maus|Mouse/ })).toHaveClass(/\bon\b/);
  await page.locator('#c-settings-dev1').getByRole('button', { name: /← ↑ →/ }).click();
  await page.click('#m-settings-back'); await page.click('#p-resume');
  await page.evaluate(() => window.__tick(40));
  const positions = () => page.evaluate(() => window.__wbDebug!.online.world().blobs.map(b => b.x));
  const before = await positions();
  await page.keyboard.down('d'); await page.evaluate(() => window.__tick(10)); await page.keyboard.up('d');
  const afterP2 = await positions();
  expect(afterP2[1]).toBeGreaterThan(before[1] + 10);
  expect(afterP2[0]).toBeCloseTo(before[0], 1);
  await page.evaluate(() => window.__tick(40));
  const beforeP1 = await positions();
  await page.keyboard.down('ArrowLeft'); await page.evaluate(() => window.__tick(10)); await page.keyboard.up('ArrowLeft');
  const afterP1 = await positions();
  expect(afterP1[0]).toBeLessThan(beforeP1[0] - 10);
  expect(afterP1[1]).toBeCloseTo(beforeP1[1], 1);
  await page.keyboard.press('Escape'); await page.click('#p-settings');
  await expect(page.locator('#c-settings-dev2').getByRole('button', { name: /WASD/ })).toHaveClass(/\bon\b/);
});
