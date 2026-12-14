import { expect, test } from '@playwright/test';
import { SCENARIOS } from './scenarios';
import { buildUrl, openScenario } from './scenario-page';

for (const viewport of ['desktop', 'mobile'] as const) {
  test(`home claim mark survives refreshed server tiers @${viewport}`, async ({ browser }, info) => {
    const scenario = SCENARIOS.find(s => s.name === 'stats-ach-no-gold' && s.viewport === viewport);
    if (!scenario) throw new Error('missing server achievement fixture');
    const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario));
    try {
      // The shared scenario opens Achievements, refreshing the production tier owner.
      await page.locator('#st-back').click();
      await expect(page.locator('#m-ach1-badge')).toBeVisible();
      await expect(page.locator('#m-ach1-badge')).toHaveText('1');
      await expect(page.locator('#m-ach1')).toHaveAccessibleName(/1/);
      await page.locator('#m-ach1').click();
      await expect(page.locator('#pf-ach [data-ach="wins"] button.ach-claim')).toBeVisible();
      await page.locator('#st-back').click();
      await expect(page.locator('#m-ach1-badge')).toBeVisible();
      await expect(page.locator('#m-ach1-badge')).toHaveText('1');
      await expect(page.locator('#m-ach1')).toHaveAccessibleName(/1/);
    } finally { await context.close(); }
  });
}
