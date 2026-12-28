import { expect, test } from '@playwright/test';

for (const [state, text] of [['refused', 'Der Raum ist voll.'], ['stale', 'Das Turnier ist gerade nicht erreichbar.']] as const) {
  test(`the note of a list with rooms (${state}) shows without scrolling on every screen size`, async ({ page }) => {
    await page.goto(`/tools/ui-library/frame.html?case=cup-list&state=${state}&locale=de`);
    const line = page.locator('#m-cup p', { hasText: text });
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
}
