import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { SCENARIOS } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

test('pause-over keeps a settled HUD frame when repainted @desktop', async ({ page }, info) => {
  await page.addInitScript(preset => { (window as unknown as { __preset: object }).__preset = preset; }, PRESETS.twoPlayers);
  await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, info.timeout);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await document.fonts.load('64px "Luckiest Guy"');
    window.__wbDebug!.pinDaytime('noon');
    window.__tick(5);
  });
  await SCENARIOS.find(s => s.name === 'pause-over')!.run(page);
  await expect(page.locator('#p-main')).toBeVisible();
  const frames = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    const paint = () => { window.__wbDebug!.paintScene(); return canvas.toDataURL(); };
    return [paint(), paint(), paint()];
  });
  // Repaint without advancing the frozen clock: a captured pause frame must not keep shaking.
  const hashes = frames.map(frame => createHash('sha256').update(frame).digest('hex'));
  expect(new Set(hashes).size, 'paused HUD pixels must be independent of cosmetic RNG draws').toBe(1);
});
