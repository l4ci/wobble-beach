import { openCase as navigateCase } from './open-case';
import { expect, test } from '@playwright/test';

// Imprint and privacy (#1378): the legal text stays readable at 320px (the cases' states are verified by declared-states.spec.ts).

test('the legal page fits 320px without sideways scrolling and keeps body text at 16px', async ({ page }) => {
  await navigateCase(page, 'legal-page', { query: '&verify=off' });
  const narrow = page.frameLocator('iframe[title="Production UI preview"]').locator('[data-state="phone-320"] .legal-page');
  const box = await narrow.evaluate(el => ({
    overflow: [el, ...el.querySelectorAll('*')].filter(n => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== 'visible').length,
    wider: [...el.querySelectorAll('*')].filter(n => n.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).map(n => n.tagName),
    font: getComputedStyle(el.querySelector('.legal p')!).fontSize,
  }));
  expect(box).toEqual({ overflow: 0, wider: [], font: '16px' });
});
