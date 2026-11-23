import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';

async function boot(page: Page) {
  await page.addInitScript(p => { (window as unknown as { __preset: unknown }).__preset = p; }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
}
async function startBotMatch(page: Page) {
  await openPlay(page); await page.click('[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => window.__tick(200));
}
/*
 * Browser projects (playwright.config.ts): @desktop tests run on the desktop and webkit projects,
 * @mobile on mobile and webkit-mobile. Only the in-match burger also runs on mobile: it overlays the
 * court, where a narrow viewport is the case that could hide it. The menu, pause-list and Settings
 * flows are pointer and keyboard flows and run on desktop only.
 */
const menuName = (page: Page, name: string) => page.locator('#menubtn').and(page.getByRole('button', { name }));

test.use({ locale: 'en-US' });

test('main menu keeps the settings cog and the text label for the menu button @desktop', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#settings-button')).toBeVisible();
  await expect(page.locator('#menubtn .mb-text')).toHaveCount(1);
  await expect(page.locator('#menubtn')).toHaveClass(/hidden/);
});

test('a match shows an icon-only burger and no settings cog @desktop @mobile', async ({ page }) => {
  await boot(page);
  await startBotMatch(page);
  const button = page.locator('#menubtn');
  await expect(button).toBeVisible();
  await expect(button.locator('.mb-text')).toBeHidden();
  await expect(button.locator('.mb-burger')).toBeVisible();
  await expect(button.locator('.mb-x')).toBeHidden();
  await expect(menuName(page, 'Menu (Esc)')).toHaveCount(1);
  await expect(page.locator('#settings-button')).toBeHidden();
});

for (const how of ['button', 'Escape'] as const) {
  test(`the burger opens the pause board, whose one X resumes via ${how} @desktop`, async ({ page }) => {
    await boot(page);
    await startBotMatch(page);
    await page.click('#menubtn'); await finishAnimations(page);
    await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
    const button = page.locator('#menubtn');
    // One X on the pause (#1204): the board's X resumes, the menu button steps aside.
    await expect(button).toBeHidden();
    await expect(page.locator('#p-close').and(page.getByRole('button', { name: 'RESUME' }))).toBeVisible();
    await expect(page.locator('#settings-button')).toBeHidden();
    if (how === 'button') await page.click('#p-close'); else await page.keyboard.press('Escape');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(button.locator('.mb-burger')).toBeVisible();
    await expect(menuName(page, 'Menu (Esc)')).toHaveCount(1);
  });
}

test('Settings sits in the pause list and returns to the paused match @desktop', async ({ page }) => {
  await boot(page);
  await startBotMatch(page);
  await page.click('#menubtn'); await finishAnimations(page);
  const order = await page.locator('#m-pause button').evaluateAll(list => list.map(b => b.id));
  expect(order).toEqual(['p-settings', 'p-stats', 'p-quests', 'p-close', 'p-main', 'p-resume']);
  await page.click('#p-settings');
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.click('#m-settings-back');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).toBe('paused');
});

for (const how of ['button', 'Escape'] as const) {
  test(`Stats & achievements sits below Settings, keeps the match paused and returns via ${how} @desktop`, async ({ page }) => {
    await boot(page);
    await startBotMatch(page);
    await page.click('#menubtn'); await finishAnimations(page);
    await expect(page.locator('#p-stats')).toHaveText('Stats & achievements');
    await page.click('#p-stats');
    await expect(page.locator('#m-stats')).toBeVisible();
    await expect(page.locator('#st-tabs button')).toHaveCount(2);
    // Switching chips does not change where Back goes.
    await page.click('#st-tab-ach');
    await page.click('#st-tab-stats');
    expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).toBe('paused');
    if (how === 'button') await page.click('#st-back'); else await page.keyboard.press('Escape');
    await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#m-stats')).toBeHidden();
    await expect(page.locator('#p-stats')).toBeFocused();
    expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).toBe('paused');
    await page.click('#p-resume');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
  });
}

test('Stats over a paused match count the running game without saving it @desktop', async ({ page }) => {
  await boot(page);
  await startBotMatch(page);
  // Play until the first point, the state this test reads, not a fixed 3000 frames: each frame renders,
  // and on a loaded machine 3000 of them took up to 58 s of the 60 s budget in webkit (#1328). The cap
  // keeps a match that never scores a failure.
  await page.evaluate(() => {
    const scored = () => window.__wbDebug!.online.world().score.some(points => points > 0);
    for (let frame = 0; frame < 3000 && !scored(); frame++) window.__tick(1);
  });
  await page.click('#menubtn'); await finishAnimations(page);
  const storage = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
  const before = await storage();
  await page.click('#p-stats');
  const cell = (label: string) => page.locator('#pf-stats .stat', { hasText: label }).locator('b');
  await expect(cell('Points')).not.toHaveText('0 : 0');
  await expect(cell('Games')).toHaveText('0');
  expect(await storage()).toBe(before);
});

test('the X is named Back while Settings is open and returns to the pause list @desktop', async ({ page }) => {
  await boot(page);
  await startBotMatch(page);
  await page.click('#menubtn'); await finishAnimations(page);
  await page.click('#p-settings');
  await expect(page.locator('#m-settings')).toBeVisible();
  const back = await page.locator('#m-settings-back').textContent();
  await expect(page.locator('#menubtn .mb-x')).toHaveAttribute('aria-label', back!.trim());
  await expect(page.locator('#menubtn')).toHaveAttribute('title', back!.trim());
  await page.click('#menubtn');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#menubtn')).toBeHidden();
  await expect(page.locator('#p-close').and(page.getByRole('button', { name: 'RESUME' }))).toBeVisible();
});
