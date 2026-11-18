import { expect, test } from '@playwright/test';

test('icon-set contact sheet covers the inventory at all sizes and surfaces', async ({ page }) => {
  // Keep the complete iframe painted: WebKit throttles stability frames for offscreen SVG sheets.
  await page.setViewportSize({ width: 1600, height: 9000 });
  await page.goto('/tools/ui-library/index.html?case=icon-set&verify=on');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(page.locator('#expectations li')).toHaveCount(88);
  await expect(page.locator('#expectations li:not([data-status="pass"])')).toHaveCount(0);
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  const bounds = await frame.locator('#library-specimen').evaluate(root => ({ bottom: root.getBoundingClientRect().bottom, viewport: innerHeight }));
  expect(bounds.viewport, 'the complete approval sheet must fit inside its preview frame').toBeGreaterThanOrEqual(bounds.bottom);
  for (const [group, count] of [['device', 5], ['rule', 8], ['cosmetic', 9], ['mark', 11], ['reaction', 6], ['achievement', 36], ['flag', 34]] as const) {
    await expect(frame.locator(`[data-glyph^="${group}:"]`)).toHaveCount(count);
  }
  for (const surface of ['sand', 'day', 'night']) {
    for (const size of [16, 24, 32]) {
      const drawings = frame.locator(`[data-surface="${surface}"] [data-size="${size}"] svg`);
      await expect(drawings).toHaveCount(75);
      const geometry = await drawings.evaluateAll(els => els.map(el => ({
        width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height,
        box: el.getAttribute('viewBox'), hidden: el.getAttribute('aria-hidden'),
        stroke: getComputedStyle(el).strokeWidth,
      })));
      for (const item of geometry) expect(item).toEqual({ width: size, height: size, box: '0 0 32 32', hidden: 'true', stroke: '2.2px' });
    }
    for (const size of [16, 24]) {
      const images = frame.locator(`[data-glyph^="flag:"] [data-surface="${surface}"] img[width="${size}"]`);
      await expect(images).toHaveCount(34);
      await expect.poll(() => images.evaluateAll(els => els.every(el => {
        const image = el as HTMLImageElement;
        return image.complete && image.naturalWidth > 0 && !!image.alt && image.width === Number(image.getAttribute('width')) && image.height === image.width * 3 / 4;
      }))).toBe(true);
    }
  }
  console.log('Measured contact sheet: 75 glyph entries × 3 sizes × 3 surfaces = 675 SVG samples; 34 flags × 2 sizes × 3 surfaces = 204 images.');
  await expect(frame.locator('[data-flag-licence]')).toContainText('Copyright (c) 2013 Panayiotis Lipiridis');
  // The atoms live alone; no cloned screen or live production controls sit behind the sheet.
  await expect(frame.locator('#library-specimen button, #library-specimen select')).toHaveCount(0);
  for (const group of ['device', 'rule', 'cosmetic', 'mark', 'reaction', 'achievement', 'flag']) {
    await frame.locator(`[data-icon-group="${group}"]`).screenshot({ path: test.info().outputPath(`icon-${group}.png`) });
  }
  await frame.locator('#library-specimen').screenshot({ path: test.info().outputPath('icon-contact-sheet.png') });
});
