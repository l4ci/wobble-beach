import { seedPage } from './boot-page';
import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

// Phone landscape: the effects volume row must not collide with its neighbours (#844).
test.use({ viewport: { width: 667, height: 375 } });

test('settings: the volume row overlaps no neighbour row and stays inside the card @desktop', async ({ page }) => {
  await page.goto('/dist/index.html');
  await seedPage(page, { preset: PRESETS.player, clear: true, now: true });
  await page.reload();
  await page.click('#settings-button');
  await page.click('#settings-tab-sound');
  const volume = page.locator('.volume-row');
  await volume.scrollIntoViewIfNeeded();
  const v = (await volume.boundingBox())!;
  const slider = (await page.locator('#settings-volume').boundingBox())!;
  const card = (await page.locator('#m-settings').boundingBox())!;
  expect(slider.x).toBeGreaterThanOrEqual(card.x);
  expect(slider.x + slider.width).toBeLessThanOrEqual(card.x + card.width);
  for (const sel of ['#c-sound', '#c-point-sound']) {
    const o = (await page.locator(sel).boundingBox())!;
    const apart = o.y + o.height <= v.y + 0.5 || o.y >= v.y + v.height - 0.5;
    expect(apart, `${sel} vs volume row`).toBe(true);
  }
  const label = (await page.locator('#l-volume').boundingBox())!;
  expect(label.y + label.height, 'phone landscape label sits above slider').toBeLessThanOrEqual(slider.y + 0.5);
});

test('settings: volume edits normalize, synchronize and persist @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html');
  await seedPage(page, { preset: PRESETS.player, clear: true, now: true });
  await page.reload();
  await page.click('#settings-button');
  await page.click('#settings-tab-sound');
  const slider = page.locator('#settings-volume');
  const number = page.locator('.volume-row input[type=number]');
  await expect(number).toHaveAccessibleName(await page.locator('#l-volume').innerText());
  await expect(slider).toHaveAttribute('min', '0');
  await expect(slider).toHaveAttribute('max', '10');
  await expect(slider).toHaveAttribute('step', '1');
  await slider.focus(); await slider.press('Home'); await slider.press('ArrowRight');
  await expect(number).toHaveValue('1');
  for (const [raw, value] of [['-3', '0'], ['14', '10'], ['3.6', '4']]) {
    await number.fill(raw);
    await expect(number).toHaveValue(raw);
    await expect(slider).toHaveValue(value);
    await number.press('Tab');
    await expect(number).toHaveValue(value);
  }
  // The repository serializes writes under an async lock; wait for the committed preference before reloading.
  await expect.poll(() => page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('bv.settings') ?? '{}') as { volume?: number };
    return saved.volume;
  })).toBe(4);
  await page.reload(); // Settings is restored from its URL along with the saved preference.
  await page.click('#settings-tab-sound');
  await expect(slider).toHaveValue('4');
  await expect(number).toHaveValue('4');
});

test('settings: "Background and crowd" sits under the effects volume, starts at the effects volume in an old save and persists (#2880) @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html');
  await seedPage(page, { preset: PRESETS.player, clear: true, now: true });
  await page.reload();
  await page.click('#settings-button');
  await page.click('#settings-tab-sound');
  const slider = page.locator('#settings-ambience-volume');
  await expect(slider).toHaveValue('10');   // the preset is a save from before the setting, with full effects
  await expect(slider).toHaveAttribute('min', '0');
  await expect(slider).toHaveAttribute('max', '10');
  const box = async (id: string) => (await page.locator(id).boundingBox())!;
  const effects = await box('#settings-volume-row'), own = await box('#settings-ambience-volume-row'), music = await box('#settings-music-volume-row');
  expect(own.y).toBeGreaterThanOrEqual(effects.y + effects.height - 0.5);
  expect(music.y).toBeGreaterThanOrEqual(own.y + own.height - 0.5);
  await slider.focus(); await slider.press('Home'); await slider.press('ArrowRight'); await slider.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('bv.settings') ?? '{}') as { ambienceVolume?: number; volume?: number };
    return [saved.ambienceVolume, saved.volume];
  })).toEqual([2, 10]);
  await page.reload();
  await page.click('#settings-tab-sound');
  await expect(slider).toHaveValue('2');
  await expect(page.locator('#settings-volume')).toHaveValue('10');
});
