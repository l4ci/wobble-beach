import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test } from '../support/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay, pickSetupInput, startMatch } from './menu-entry';

for (const mode of ['2p', 'tournament'] as const) test(`paused ${mode} participant inputs still control their own player through Settings @desktop`, async ({ page }) => {
  await seedPage(page, { preset: mode === '2p' ? PRESETS.twoPlayers : PRESETS.tournament, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  if (mode === '2p') {
    await startMatch(page, '2p', async () => {
      for (const [side, label] of ['Maus|Mouse', '← ↑ →'].entries()) {
        await pickSetupInput(page.locator('#m-slots > .slot').nth(side).locator(':scope > .chips').last(), new RegExp(label));
      }
    });
  } else {
    await openPlay(page); await clickTile(page, `.modebtn[data-mode="${mode}"]`);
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
  const device = (side: number) => page.locator(`#c-settings-dev${side} .dd-btn`), option = (side: number, name: RegExp) => page.locator(`#c-settings-dev${side} [role=option]`, { hasText: name });
  await device(2).click();
  await expect(option(2, /Maus|Mouse/)).toHaveAttribute('aria-disabled', 'true');
  await option(2, /WASD/).click();
  await expect(device(2)).toContainText('WASD');
  await expect(device(1)).toContainText(/Maus|Mouse/);
  await device(1).click(); await option(1, /← ↑ →/).click();
  await page.click('#m-settings-back'); await page.click('#p-resume');
  await page.evaluate(() => window.__tick(120));   // 3, 2, 1 (#2966), then play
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
  await expect(device(2)).toContainText('WASD');
});
