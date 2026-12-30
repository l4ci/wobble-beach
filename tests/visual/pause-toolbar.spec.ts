import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';
import { collectPageErrors } from '../support/page-errors';

async function boot(page: Page) {
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
}
async function startBotMatch(page: Page) {
  await openPlay(page); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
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
  const order = await page.locator('#m-pause button').evaluateAll(list => list.map(b => b.id || Object.keys((b as HTMLElement).dataset)[0]));
  expect(order).toEqual(['p-settings', 'p-stats', 'p-quests', 'p-who-0', 'p-who-1', 'p-who-back', 'omCancel', 'omYes', 'p-close', 'p-main', 'p-resume']);
  await page.click('#p-settings');
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.click('#m-settings-back');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).toBe('paused');
});

for (const how of ['button', 'Escape'] as const) {
  test(`Statistics sits below Settings, keeps the match paused and returns via ${how} @desktop`, async ({ page }) => {
    await boot(page);
    await startBotMatch(page);
    await page.click('#menubtn'); await finishAnimations(page);
    await expect(page.locator('#p-stats')).toHaveText('Statistics');
    await page.click('#p-stats');
    await expect(page.locator('#m-me')).toBeVisible();
    // Edit and Public profile would leave the match.
    await expect(page.locator('#me-actions')).toBeHidden();
    expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).toBe('paused');
    if (how === 'button') await page.click('#me-back'); else await page.keyboard.press('Escape');
    await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#m-me')).toBeHidden();
    await expect(page.locator('#p-stats')).toBeFocused();
    expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).toBe('paused');
    await page.click('#p-resume');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
  });
}

// #3085: the statistics and the achievements are two entries of the pause list; each X leads back to its own entry.
test('My profile and Goals over a paused match return to the pause list @desktop @mobile', async ({ page }) => {
  const errors = collectPageErrors(page);
  await boot(page);
  await startBotMatch(page);
  await page.click('#menubtn'); await finishAnimations(page);
  const pause = page.url();
  await page.click('#p-stats');
  await expect(page.locator('#m-me')).toBeVisible();
  await expect(page.locator('#m-me [role=tablist]')).toHaveCount(0);
  await page.click('#me-back');
  await expect(page.locator('#p-stats')).toBeFocused();
  // The former address of the achievements opens their tab of Goals, still over the pause list.
  await page.evaluate(() => { location.hash = '/profile/achievements'; });
  await expect(page).toHaveURL(/#\/quests$/);
  await expect(page.locator('#goals-tab-ach')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#pf-ach .achr').first()).toBeVisible();
  await expect(page.locator('#pf-ach .ach-claim')).toHaveCount(0);   // a running preview pays nothing
  await page.click('#quest-close');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-quests')).toBeFocused();
  await page.click('#p-stats');
  await expect(page).toHaveURL(/#\/me$/);
  const length = await page.evaluate(() => history.length);
  await page.click('#me-back');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-me')).toBeHidden();
  expect(page.url()).toBe(pause);
  expect(await page.evaluate(() => history.length)).toBe(length);
  expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).toBe('paused');
  expect(errors).toEqual([]);
});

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
  const value = (stat: string) => page.locator(`#pf-stats [data-stat="${stat}"] b`);
  await expect(value('points')).not.toHaveText('0 : 0');
  await expect(value('games')).toHaveText('0');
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

// #3074: Settings hides the logo and leaves no room for it, from the home screen and from the pause list.
test('Settings hides the logo and does not reserve its room above the card @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await boot(page);
  const floor = () => page.evaluate(() => getComputedStyle(document.getElementById('menu')!).getPropertyValue('--panel-floor').trim());
  await page.click('#settings-button');
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#m-brand .logo')).toBeHidden();
  expect(await floor(), 'home Settings has no logo to clear').toBe('');
  await page.click('#m-settings-back');
  await startBotMatch(page);
  await page.click('#menubtn'); await finishAnimations(page);
  await page.click('#p-settings');
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#m-brand .logo')).toBeHidden();
  expect(await floor(), 'pause Settings has no logo to clear').toBe('');
});
