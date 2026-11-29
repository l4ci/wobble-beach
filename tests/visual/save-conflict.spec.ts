import { expect, test, type Locator } from '@playwright/test';
import { buildUrl, openScenario } from './scenario-page';
import { SCENARIOS } from './scenarios';

// #1720: the save choice sits on the beach board in a native dialog outside the menu. The touch guard of the game input
// swallows taps outside its UI allowlist (#1722), so every step of the popup must answer a real tap, not only a click.
test('the save-choice board answers taps and clicks through both steps @desktop @mobile', async ({ browser }, info) => {
  const scenario = SCENARIOS.find(s => s.name === 'profile-account-save-conflict')!;
  const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario));
  try {
    const touch = info.project.use.hasTouch === true;
    const press = (target: Locator) => (touch ? target.tap() : target.click());
    const popup = page.locator('#save-conflict');
    await expect(popup.locator('.board > .ptitle > h1')).toHaveText('Synchronisierungskonflikt');
    await expect(popup.locator('.board-body [data-keep]')).toHaveCount(2);

    await press(popup.locator('[data-keep="other"]'));
    await expect(popup.locator('.board > .ptitle > h1')).toHaveText('Anderen Spielstand löschen?');
    await expect(popup.locator('.board-foot [data-act="confirm"]')).toBeVisible();
    await expect(popup.locator('[data-act="back"]')).toBeFocused();

    await press(popup.locator('[data-act="back"]'));
    await expect(popup.locator('.board-body [data-keep]')).toHaveCount(2);

    await press(popup.locator('[data-act="later"]'));
    await expect(popup).toBeHidden();
  } finally {
    await context.close();
  }
});
