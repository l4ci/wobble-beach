import { expect, test } from '@playwright/test';

// Chromium only: a layout fact.
test('why a friend cannot be invited shows without scrolling on every screen size', async ({ page }) => {
  await page.goto('/tools/ui-library/frame.html?case=cup-invite&state=error');
  const line = page.locator('#m-cup p', { hasText: 'Sunny' });
  await expect(line).toHaveCount(1);
  for (const [width, height] of [[1280, 800], [844, 390], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    // Nothing covers its middle: neither the edge of the list nor the foot.
    await expect.poll(() => line.evaluate(p => {
      const r = p.getBoundingClientRect(), at = document.elementFromPoint(r.left + 10, r.top + r.height / 2);
      return r.height > 0 && r.bottom <= innerHeight && at !== null && p.contains(at);
    }), { message: `${width}x${height}` }).toBe(true);
  }
});
