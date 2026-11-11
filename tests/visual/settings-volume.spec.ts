import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

// Phone landscape: the effects volume row must not collide with its neighbours (#844).
test.use({ viewport: { width: 667, height: 375 } });

test('settings: the volume row overlaps no neighbour row and stays inside the card @desktop', async ({ page }) => {
  await page.goto('/dist/index.html');
  await page.evaluate((preset) => { localStorage.clear(); for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.reload();
  await page.click('#settings-button');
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
  expect(label.x + label.width, 'label ends before slider').toBeLessThanOrEqual(slider.x + 0.5);
});
