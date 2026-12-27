import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

/** The five own-set slots share one row (#2687): on the narrowest phones a longer slot name would wrap or break inside the word. */
for (const viewport of [{ width: 320, height: 568 }, { width: 568, height: 320 }, { width: 667, height: 375 }, { width: 844, height: 390 }]) {
  test(`slot names stay on one line in every language at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const locale of ['da', 'de', 'en', 'es', 'fr', 'it', 'pl', 'tr']) {
      await openCase(page, 'wardrobe-own-sets', { frame: true, query: `state=own-replace&locale=${locale}` });
      await expect(page.locator('#inv-buy')).toBeVisible();
      const names = await page.locator('.own-strip b').evaluateAll(els => els.map(el => {
        const text = document.createRange(); text.selectNodeContents(el);
        return { name: el.textContent, lines: text.getClientRects().length, fits: text.getBoundingClientRect().width <= el.closest('.own')!.clientWidth };
      }));
      expect(names, locale).toHaveLength(5);
      expect(names.filter(n => n.lines !== 1 || !n.fits), locale).toEqual([]);
      // Both pictures of the replace question stay in view beside its buttons. A small phone held sideways has no room for them: the question names the set.
      if (viewport.width > viewport.height && viewport.width <= 700) await expect(page.locator('#inv-vbar')).toBeHidden();
      else expect(await page.locator('#inv-vbar').evaluate(el => el.scrollWidth - el.clientWidth), locale).toBeLessThanOrEqual(0);
      // The buttons keep their whole text inside the bar.
      expect(await page.locator('#inv-foot').evaluate(foot => [...foot.querySelectorAll<HTMLElement>('#inv-buy, #inv-no')].every(b => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().left >= foot.getBoundingClientRect().left - 1 && b.getBoundingClientRect().right <= foot.getBoundingClientRect().right + 1)), locale).toBe(true);
    }
  });
}
