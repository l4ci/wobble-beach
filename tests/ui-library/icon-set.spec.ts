import { openCase as navigateCase } from './open-case';
import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { ICON_GLYPH_GROUPS, ICON_SHEET_STATES } from '../../tools/ui-library/obligations';
import { ACH } from '../../src/data/achievements';
import { COUNTRY_CODES } from '../../src/data/countries';

test('icon-set contact sheet covers the inventory at all sizes and surfaces', async ({ page }) => {
  // Keep the complete iframe painted: WebKit throttles stability frames for offscreen SVG sheets.
  await page.setViewportSize({ width: 1600, height: 9000 });
  await navigateCase(page, 'icon-set', { query: '&verify=on' });
  await expect(page.locator('#expectations li')).toHaveCount(ICON_SHEET_STATES.length);
  await expect(page.locator('#expectations li:not([data-status="pass"])')).toHaveCount(0);
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  const bounds = await frame.locator('#library-specimen').evaluate(root => ({ bottom: root.getBoundingClientRect().bottom, viewport: innerHeight }));
  expect(bounds.viewport, 'the complete approval sheet must fit inside its preview frame').toBeGreaterThanOrEqual(bounds.bottom);
  for (const [group, count] of [...Object.entries(ICON_GLYPH_GROUPS).map(([group, ids]) => [group, ids.length] as const), ['achievement', ACH.length] as const]) {
    await expect(frame.locator(`[data-glyph^="${group}:"]`)).toHaveCount(count);
  }
  const drawingCount = Object.entries(ICON_GLYPH_GROUPS).filter(([group]) => group !== 'flag').reduce((sum, [, ids]) => sum + ids.length, ACH.length);
  for (const surface of ['sand', 'day']) {
    for (const size of [16, 24, 32]) {
      const drawings = frame.locator(`[data-surface="${surface}"] [data-size="${size}"] svg`);
      await expect(drawings).toHaveCount(drawingCount);
      const geometry = await drawings.evaluateAll(els => els.map(el => ({
        width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height,
        box: el.getAttribute('viewBox'), hidden: el.getAttribute('aria-hidden'),
        stroke: el.getAttribute('stroke-width'), effectiveStroke: getComputedStyle(el).strokeWidth, achievement: el.closest('[data-glyph]')!.getAttribute('data-glyph')!.startsWith('achievement:'),
      })));
      for (const item of geometry) {
        expect(item).toMatchObject({ width: size, height: size, box: '0 0 32 32', hidden: 'true' });
        expect(item.effectiveStroke).toBe('2.2px');
        if (!item.achievement) expect(item.stroke).toBe('2.2');
      }
    }
    for (const size of [16, 24, 32]) {
      const images = frame.locator(`[data-glyph^="flag:"] [data-surface="${surface}"] img[width="${size}"]`);
      await expect(images).toHaveCount(COUNTRY_CODES.length);
      await expect.poll(() => images.evaluateAll(els => els.every(el => {
        const image = el as HTMLImageElement;
        return image.complete && image.naturalWidth > 0 && !!image.alt && image.width === Number(image.getAttribute('width')) && image.height === image.width * 3 / 4;
      }))).toBe(true);
    }
  }
  await expect(frame.locator('[data-flag-licence]')).toContainText('Copyright (c) 2013 Panayiotis Lipiridis');
  // The atoms live alone; no cloned screen or live production controls sit behind the sheet.
  await expect(frame.locator('#library-specimen button, #library-specimen select')).toHaveCount(0);
  for (const group of ['device', 'rule', 'cosmetic', 'mark', 'achievement', 'flag']) {
    await frame.locator(`[data-icon-group="${group}"]`).screenshot({ path: test.info().outputPath(`icon-${group}.png`) });
  }
  await frame.locator('#library-specimen').screenshot({ path: test.info().outputPath('icon-contact-sheet.png') });
});

for (const viewport of ['320x568', '844x390']) {
  for (const [id, state] of [['setup-custom-rules', 'custom-rules'], ['settings-default', 'tab-input'], ['onboarding', 'default'], ['online-lobby', 'custom-rules'], ['pause-overview', 'custom-rules']]) {
    test(`device and rule screen preview ${id} ${viewport}`, async ({ page }) => {
      const [width, height] = viewport.split('x').map(Number);
      await page.setViewportSize({ width, height });
      await openVerifiedFrame(page, id, state);
      if (id === 'online-lobby') await page.locator('#olcu-speed [role=combobox]').click();   // the lobby's icons stand in the options of its dropdowns
      await expect(page.locator('.inline-icon svg[aria-hidden="true"]:visible').first()).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`${id}-${state}-${viewport}.png`) });
    });
  }
}

/** Flag-bearing screens at the small viewports: the drawn flag decodes, shows and does not widen the page (#1107). */
for (const viewport of ['320x568', '844x390']) {
  for (const [id, state] of [['profile-settings', 'settings'], ['setup-bot', 'profile-slot'], ['online-status-views', 'found-host']]) {
    test(`flag-bearing screen ${id} ${viewport}`, async ({ page }) => {
      const [width, height] = viewport.split('x').map(Number);
      await page.setViewportSize({ width, height });
      await openVerifiedFrame(page, id, state);
      const flag = page.locator('.flag-icon img:visible').first();
      await expect(flag).toBeVisible();
      await expect.poll(() => flag.evaluate(el => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
}
