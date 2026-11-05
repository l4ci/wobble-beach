import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { collectErrors } from './errors';
import { waitForBuildBoot } from './wait-for-state';
import { openReplayFixture } from './replay-viewer-helpers';

test.use({ locale: 'de-DE' });

test('viewer plays through real court, transports, timeline and keyboard without persisting progression @desktop @mobile', async ({ page }, info) => {
  const errors = collectErrors(page);
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.evaluate(() => window.__tick(5));
  const snapshot = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => !k.startsWith('bv.replay'))));
  const before = await snapshot();
  await openReplayFixture(page);
  await expect(page.locator('#m-replay-viewer')).toBeVisible();
  await expect(page.locator('#replay-loading')).toBeHidden();
  await expect(page.locator('#replay-toggle')).toHaveText('Pause');
  await page.locator('#replay-toggle').click();
  const timeline = page.locator('#replay-timeline');
  const tick = async () => Number(await timeline.getAttribute('aria-valuenow'));
  const end = Number(await timeline.getAttribute('aria-valuemax'));
  const rect = (await timeline.boundingBox())!;
  await page.mouse.click(rect.x + rect.width * .4, rect.y + rect.height / 2);
  const at40 = await tick();
  // WebKit rounds native pointer coordinates to CSS pixels. The unit seam covers an exact 40%.
  expect(Math.abs(at40 - end * .4)).toBeLessThanOrEqual(Math.ceil(end / rect.width));
  await expect(page.locator('#replay-time')).toHaveText(`0:${String(Math.floor(at40 / 60)).padStart(2, '0')} / 1:00`);
  await page.locator('#replay-backward').click(); expect(await tick()).toBe(at40 - 300);
  await page.locator('#replay-forward').click(); expect(await tick()).toBe(at40);
  await page.keyboard.press('ArrowRight'); expect(await tick()).toBe(at40 + 300);
  await page.keyboard.press('ArrowLeft'); expect(await tick()).toBe(at40);
  await page.keyboard.press('Space'); await page.evaluate(() => window.__tick(60));
  expect(await tick()).toBeGreaterThan(at40);
  await page.keyboard.press('Space'); const paused = await tick(); await page.evaluate(() => window.__tick(60)); expect(await tick()).toBe(paused);
  const forward = page.locator('#replay-forward');
  const box = (await forward.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.evaluate(() => window.__tick(36)); await page.mouse.up(); expect(await tick()).toBeGreaterThan(paused + 300);
  await expect(page.locator('.replay-mark').first()).toHaveAttribute('aria-label', /Sunny|Ocean/);
  await expect(page.locator('#replay-close')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape'); await expect(page.locator('#m-replays')).toBeVisible();
  expect(await snapshot()).toEqual(before); expect(errors).toEqual([]);
});
