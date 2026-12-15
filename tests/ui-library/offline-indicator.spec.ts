import { openCase as navigateCase } from './open-case';
import type {} from '../../tools/ui-library/offline-fixture';
import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

for (const where of ['home', 'match', 'result']) {
  test(`offline indicator: ${where} updates in place and explains missing rewards`, async ({ page }) => {
    await navigateCase(page, `offline-${where}`, { frame: true, query: '&verify=off' });
    await expect(page.locator('#settings-button')).toBeVisible();
    const badge = page.locator('#offline-indicator');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAccessibleName('Offline');
    await badge.click();
    await expect(page.getByRole('tooltip')).toHaveText('Offline: Matches bringen keine Belohnung');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toBeHidden();
    await badge.focus(); await page.keyboard.press('Space');
    await expect(page.getByRole('tooltip')).toBeVisible();
    await page.evaluate(() => window.__offlineIndicatorFixture!('live'));
    await expect(page.getByRole('tooltip')).toBeHidden();
    // pending: the first economy read has not answered and no request failed: the server is not known to be unreachable (#1908).
    for (const [mode, reach, visible, pending] of [
      ['live', 'ok', false, false], ['live', 'offline', true, false], ['live', 'ok', false, false],
      ['live', 'unreachable', true, false], ['offline', 'ok', true, false], ['local', 'offline', false, false],
      ['offline', 'ok', false, true], ['offline', 'offline', true, true],
    ] as const) {
      await page.evaluate(([m, r, p]) => window.__offlineIndicatorFixture!(m, r, true, p), [mode, reach, pending] as const);
      if (visible) await expect(badge).toBeVisible(); else await expect(badge).toBeHidden();
    }
    // unconfirmed (#2520): an account device without a confirmed session shows it; the session arriving hides it again.
    await page.evaluate(() => window.__offlineIndicatorFixture!('offline', 'ok', true, true, true));
    await expect(badge).toBeVisible();
    await page.evaluate(() => window.__offlineIndicatorFixture!('live'));
    await expect(badge).toBeHidden();
    await page.evaluate(() => window.__offlineIndicatorFixture!('offline', 'offline', false));
    await expect(badge).toBeHidden();
  });
}

test('offline indicator: every declared state is executable', async ({ page }) => {
  for (const state of ['offline', 'live', 'browser-offline', 'unreachable', 'local-only', 'no-profile', 'pending', 'unconfirmed', 'explanation']) {
    await openVerifiedFrame(page, 'offline-home', state);
  }
});

for (const where of ['home', 'match', 'result']) {
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800]]) {
    test(`offline indicator: ${where} fits ${width}x${height} clear of HUD and controls`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await openVerifiedFrame(page, `offline-${where}`, 'offline');
      await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished)));
      const badge = page.locator('#offline-indicator'), box = (await badge.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      const score = await page.evaluate(() => window.__offlineIndicatorScore?.());
      if (score) expect(box.x + box.width <= score.left || box.x >= score.right || box.y + box.height <= score.top || box.y >= score.bottom, 'offline icon clear of score').toBe(true);
      for (const id of ['menubtn', 'settings-button', 'm-profile1', 'm-gold', 'm-news-icon', 'm-replays1']) {
        const control = page.locator(`#${id}`);
        if (!await control.isVisible()) continue;
        const other = (await control.boundingBox())!;
        expect(box.x + box.width <= other.x || box.x >= other.x + other.width || box.y + box.height <= other.y || box.y >= other.y + other.height, id).toBe(true);
      }
      await badge.click();
      const tip = (await page.getByRole('tooltip').boundingBox())!;
      expect(tip.x).toBeGreaterThanOrEqual(0);
      expect(tip.x + tip.width).toBeLessThanOrEqual(width);
      expect(tip.y + tip.height).toBeLessThanOrEqual(height);
      await page.screenshot({ path: info.outputPath(`offline-${where}-${width}.png`) });
    });
  }
}

test('offline indicator: changing language updates the explanation before and after opening it', async ({ page }) => {
  await openVerifiedFrame(page, 'offline-home', 'offline');
  await page.evaluate(() => window.__offlineIndicatorLanguage!('en'));
  const badge = page.locator('#offline-indicator');
  await expect(badge).toHaveAttribute('aria-description', 'Offline: matches earn no reward');
  await badge.click();
  await expect(page.getByRole('tooltip')).toHaveText('Offline: matches earn no reward');
  await page.evaluate(() => window.__offlineIndicatorLanguage!('fr'));
  await expect(badge).toHaveAccessibleName('Hors ligne');
  await expect(page.getByRole('tooltip')).toHaveText('Hors ligne : les matchs ne donnent aucune récompense');
});
