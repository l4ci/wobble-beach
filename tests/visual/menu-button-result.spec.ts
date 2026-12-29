import { expect, test } from '@playwright/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { setViewport, startMatch, tick } from './scenarios';

// #3098: the last point changes neither the look nor the place of the menu button; the gear joins on its left. The large window has a menu factor over 1.
for (const [tag, size] of [['@desktop', { width: 1280, height: 800 }], ['@desktop large', { width: 1920, height: 1080 }], ['@mobile', { width: 393, height: 720 }]] as const) {
  test(`the menu button keeps its icon, place and size on the result ${tag}`, async ({ page }) => {
    await seedPage(page, { preset: PRESETS.twoPlayers, clock: 'deterministic' });
    await page.goto('/dist/index.html?wbdebug=1');
    await page.evaluate(() => window.__tick(5));
    await setViewport(page, size);
    await startMatch(page, '2p');
    await tick(page, 100);
    const button = page.locator('#menubtn');
    const look = async () => {
      await expect(button.locator('.mb-burger')).toBeVisible();
      await expect(button.locator('.mb-text')).toBeHidden();
      await expect(button).toHaveAccessibleName(/^(Menü|Menu)/);
      return (await button.boundingBox())!;
    };
    const inMatch = await look();
    await page.evaluate(() => {
      window.__wbDebug!.setScore([14, 0]);
      const over = document.getElementById('gameover')!;
      for (let i = 0; i < 40 && over.hidden; i++) window.__tick(100);
    });
    await expect(page.locator('#gameover')).toBeVisible();
    expect(await look()).toEqual(inMatch);
    const gear = (await page.locator('#settings-button').boundingBox())!;
    expect(gear.x + gear.width, 'the gear is left of the button').toBeLessThan(inMatch.x);
    await button.click();
    await expect(page.locator('#m-pause')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#gameover')).toBeVisible();
    expect(await look()).toEqual(inMatch);
    await page.click('#go-exit');
    await expect(button).toBeHidden();
  });
}
