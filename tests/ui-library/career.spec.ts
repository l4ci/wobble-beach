import { openCase as navigateCase } from './open-case';
import { expect, test } from '@playwright/test';

// #1725 T1: the plain career list renders every state with its expectations verified; the beach board follows in T3.
for (const state of ['fresh', 'mid-league', 'league-complete', 'complete']) {
  test(`career ${state} renders and passes its expectations`, async ({ page }) => {
    await navigateCase(page, `career-${state}`, { query: '&viewport=390x844' });
    await expect(page.locator('#expectations li[data-status="pass"]').first()).toBeVisible();
    await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
    await expect(page.frameLocator('iframe[title="Production UI preview"]').locator('#m-career .career-opp')).toHaveCount(20);
  });
}
