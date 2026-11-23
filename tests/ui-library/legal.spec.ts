import { expect, test } from '@playwright/test';

// Imprint and privacy (#1378): both library cases and Settings verify their states, and the legal text stays readable at 320px.
test('the legal cases pass their runtime expectations', async ({ page }) => {
  for (const id of ['legal-page', 'legal-links', 'settings-default', 'onboarding']) {
    await page.goto(`/tools/ui-library/index.html?case=${id}`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    await expect(page.locator('#expectations li[data-status="fail"]'), `${id} has a failing expectation`).toHaveCount(0);
    await expect(page.locator('#expectations li[data-status="pass"]').first(), `${id} verified something`).toBeVisible();
  }
});

test('the legal page fits 320px without sideways scrolling and keeps body text at 16px', async ({ page }) => {
  await page.goto('/tools/ui-library/index.html?case=legal-page&verify=off');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const narrow = page.frameLocator('iframe[title="Production UI preview"]').locator('[data-state="phone-320"] .legal-page');
  const box = await narrow.evaluate(el => ({
    overflow: [el, ...el.querySelectorAll('*')].filter(n => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== 'visible').length,
    wider: [...el.querySelectorAll('*')].filter(n => n.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).map(n => n.tagName),
    font: getComputedStyle(el.querySelector('.legal p')!).fontSize,
  }));
  expect(box).toEqual({ overflow: 0, wider: [], font: '16px' });
});
