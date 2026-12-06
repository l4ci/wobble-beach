import { openCase as navigateCase } from './open-case';
import type {} from '../../tools/ui-library/link-status-fixture';
import { expect, test, type Locator } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

const STATES = ['good', 'fair', 'poor', 'measuring', 'waiting', 'beside-offline', 'not-online'];
const apart = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean =>
  a.x + a.width <= b.x || a.x >= b.x + b.width || a.y + a.height <= b.y || a.y >= b.y + b.height;
const filledBars = (mark: Locator) => mark.locator('.lb').evaluateAll(bars => bars.filter(b => getComputedStyle(b).fill !== 'none').length);

test('online link: every declared state is executable', async ({ page }) => {
  for (const state of STATES) await openVerifiedFrame(page, 'online-link-status', state);
});

test('online link: steps are bars with a name, the notice comes and goes with the wait', async ({ page }) => {
  await navigateCase(page, 'online-link-status', { frame: true, query: '&verify=off' });
  const mark = page.locator('#link-mark'), wait = page.locator('#link-wait');
  await expect(mark).toHaveAccessibleName('Verbindung: gut');
  expect(await filledBars(mark)).toBe(3);
  await expect(wait).toBeHidden();
  for (const [rtt, jitter, name, bars] of [[150, 12, 'Verbindung: mittel', 2], [320, 70, 'Verbindung: schwach', 1], [40, 3, 'Verbindung: gut', 3]] as const) {
    await page.evaluate(([r, j]) => window.__linkStatusFixture!({ rttMs: r, jitterMs: j }), [rtt, jitter] as const);
    await expect(mark).toHaveAccessibleName(name);
    expect(await filledBars(mark)).toBe(bars);
  }
  // A wait under the threshold says nothing; past it, the notice shows; when play continues it goes.
  await page.evaluate(() => { window.__linkStatusFixture!({ waitMs: 1000, waitPhases: 1 }); window.__linkStatusFixture!({ waiting: true, waitMs: 1150, waitPhases: 2 }); });
  await expect(wait).toBeHidden();
  await page.evaluate(() => window.__linkStatusFixture!({ waitMs: 1210 }));
  await expect(page.getByRole('status').filter({ hasText: 'Warte auf Gegner' })).toBeVisible();
  await page.evaluate(() => window.__linkStatusFixture!({ waiting: false, waitMs: 1300 }));
  await expect(wait).toBeHidden();
  await page.evaluate(() => window.__linkStatusFixture!({ active: false }));
  await expect(page.locator('#link-status')).toBeHidden();
  await page.evaluate(() => window.__linkStatusFixture!({ active: true }));
  await page.evaluate(() => window.__linkStatusLanguage!('en'));
  await expect(mark).toHaveAccessibleName('Connection: good');
});

for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800]]) {
  test(`online link: fits ${width}x${height} under the offline icon, clear of score and controls`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'online-link-status', 'beside-offline');
    await page.evaluate(() => { window.__linkStatusFixture!({ rttMs: 320, jitterMs: 70, waiting: true, waitMs: 0, waitPhases: 1 }, true); window.__linkStatusFixture!({ waitMs: 400 }, true); });
    await expect(page.locator('#link-wait')).toBeVisible();
    const score = await page.evaluate(() => window.__linkStatusScore?.());
    const offline = (await page.locator('#offline-indicator').boundingBox())!;
    for (const id of ['link-mark', 'link-wait']) {
      const box = (await page.locator(`#${id}`).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(apart(box, offline), `${id} clear of the offline icon`).toBe(true);
      if (score) expect(apart(box, { x: score.left, y: score.top, width: score.right - score.left, height: score.bottom - score.top }), `${id} clear of score`).toBe(true);
      for (const control of ['menubtn', 'settings-button']) {
        const other = page.locator(`#${control}`);
        if (await other.isVisible()) expect(apart(box, (await other.boundingBox())!), `${id} clear of ${control}`).toBe(true);
      }
    }
    // Same column as the offline icon, under it; the notice centred under the score block.
    const mark = (await page.locator('#link-mark').boundingBox())!, wait = (await page.locator('#link-wait').boundingBox())!;
    expect(Math.abs(mark.x - offline.x)).toBeLessThan(2);
    expect(mark.y).toBeGreaterThan(offline.y + offline.height);
    if (score) {
      expect(wait.y).toBeGreaterThanOrEqual(score.bottom);
      expect(Math.abs(wait.x + wait.width / 2 - (score.left + score.right) / 2)).toBeLessThan(2);
    }
    await page.screenshot({ path: info.outputPath(`online-link-${width}.png`) });
  });
}
