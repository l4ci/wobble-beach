import { expect, test } from '@playwright/test';
import { ARENAS, type Arena } from '../../src/config/arenas';

type Measure = typeof import('./measure-backgrounds')['measure'];
declare global { interface Window { measureBackground: Measure } }

/** Loudness in LUFS of the preview the maintainer approved by ear (#2875, `measured.json`). */
const APPROVED: Record<Arena, number> = { beach: -46.5, city: -46.5, stadium: -44.5, jungle: -46.5, snow: -46.5, canyon: -46.5, lake: -46.5, moon: -46.5, cove: -46.5 };

test('each arena background is as loud as in the approved preview and loops without a gap or a click (#2880)', async ({ page }) => {
  await page.route('**/blank.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' }));
  for (const id of ARENAS) {
    await page.goto('/blank.html');
    await page.addScriptTag({ type: 'module', url: '/tests/ui-library/measure-backgrounds.ts' });
    await page.waitForFunction(() => 'measureBackground' in window);
    const seen = await page.evaluate(arena => window.measureBackground(arena), id);
    console.info(`${id}: ${seen.loudness.toFixed(1)} LUFS, loop ${seen.loop.toFixed(2)} s, seam step ${seen.click.toFixed(2)} of the largest, seam ${seen.gap.toFixed(1)} dB above the quietest 50 ms, peak ${seen.peak.toFixed(3)}`);
    expect(Math.abs(seen.loudness - APPROVED[id]), `${id} loudness`).toBeLessThanOrEqual(1);
    expect(seen.click, `${id} click`).toBeLessThanOrEqual(1);
    expect(seen.gap, `${id} gap`).toBeGreaterThanOrEqual(-1);
    expect(seen.files, `${id} files`).toBe(1);
  }
});
