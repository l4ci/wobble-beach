import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

test('Gingerbread set previews its real items on cookie and Orange in both directions and all head shapes', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-winter', 'gingerbread');
  for (const state of ['gingerbread', 'gingerbread-orange']) {
    const canvases = page.locator(`canvas[data-winter="${state}"][data-drawn="true"]`);
    await expect(canvases).toHaveCount(6);
    const resolved = await canvases.first().evaluate(async () => {
      const path = '/src/render/skins/registry.ts';
      const { resolveSkin } = await import(path) as typeof import('../../src/render/skins/registry');
      const skin = resolveSkin({ id: 'bumps', parts: ['icingoutfit', 'icingsmile', 'candyeyes', 'icingswirl'] });
      return { overlays: skin.parts.map(p => p.id), eyes: skin.eyes?.id };
    });
    expect(resolved).toEqual({ overlays: ['icingoutfit', 'icingsmile', 'icingswirl'], eyes: 'candyeyes' });
    await canvases.first().screenshot({ path: test.info().outputPath(`${state}.png`) });
  }
});
