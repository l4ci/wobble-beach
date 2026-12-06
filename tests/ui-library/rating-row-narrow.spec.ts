import { openCase as navigateCase } from './open-case';
import { expect, test } from '@playwright/test';

// #1456: the online-end case at the phone presets. The verify run ends in ranked-rated, the last state; the rating row then sits
// in the frame with the production CSS, in the end board's body (#1624) under the score, with a side margin, and its text fits the box.
for (const locale of ['de', 'en']) for (const viewport of ['320x568', '375x667', '390x844']) {
  test(`online-end ranked-rated (${locale}) keeps the rating row inside a ${viewport} phone`, async ({ page }) => {
    await navigateCase(page, 'online-end', { query: `&locale=${locale}&viewport=${viewport}` });
    await expect(page.locator('#expectations li[data-state="ranked-rated"]').first()).toHaveAttribute('data-status', 'pass');
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    const m = await frame.locator('#oe-rating').evaluate(row => {
      const r = row.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, page: document.documentElement.clientWidth, position: getComputedStyle(row).position, overflow: row.scrollWidth > row.clientWidth };
    });
    const width = Number(viewport.split('x')[0]);
    expect(m.page).toBe(width);
    expect(m.position, 'a row in the board body, not placed over the court (#1624)').toBe('static');
    expect(m.left).toBeGreaterThanOrEqual(8);
    expect(m.right).toBeLessThanOrEqual(width - 8);
    expect(m.overflow).toBe(false);
  });
}
