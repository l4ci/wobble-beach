import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { allowLocalModes, openPlay } from './menu-entry';
import { PRESETS } from './presets';
import { installMenuPad } from '../support/menu-pad';

for (const [screen, chip, dropdown, scroller] of [
  ['solo', '#cu-deuce', '#cu-touch', '#m-step2'],
  ['tournament', '#tcu-deuce', '#tcu-touch', '#t-rules-pop .board-body'],
  ['online', '#olcu-deuce', '#olcu-touch', '#m-online'],
] as const) {
  test(`${screen} custom rule picks keep position and focus in the app @desktop @mobile`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 390 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedPage(page, { preset: PRESETS.playerGold });
    await page.goto('/dist/index.html');
    await allowLocalModes(page);
    await openPlay(page);
    if (screen === 'online') {
      await clickTile(page, '#oc-friend');
      await page.locator('#ol-rules button').last().click();
    }
    else {
      await clickTile(page, `.modebtn[data-mode="${screen === 'solo' ? 'bot' : 'tournament'}"]`);
      await page.locator(screen === 'solo' ? '#m-rules-head' : '#t-fold-head').click();
      await page.locator(screen === 'solo' ? '#c-rules button' : '#t-rules button').last().click();
      if (screen === 'tournament') await page.locator('#t-rules-edit').click();
    }
    await page.evaluate(() => document.fonts.ready);
    // Basic has five rows, including the binary lead rule and the final touches dropdown.
    await page.locator('[role=tab][data-tab=basic]:visible').click();
    const tabs = page.locator('[id^=tabs-] [role=tab]:visible');   // the rule tabs; the lobby has two of its own (#3257)
    await expect(tabs).toHaveCount(3);
    const help = page.locator(`${chip}`).locator('..').locator('.helpbtn');
    const selectedBefore = await page.locator(`${chip} [aria-pressed=true]`).textContent();
    if (info.project.use.hasTouch) await help.tap(); else await help.click();
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[role=tooltip]:visible')).toBeVisible();
    if (info.project.use.hasTouch) await help.tap(); else await help.press('Escape');
    await expect(help).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator(`${chip} [aria-pressed=true]`)).toHaveText(selectedBefore!);
    // WebKit rounds the position when the line of rules above changes its text, so one pixel is no jump.
    const offset = () => page.locator(scroller).evaluate(el => el.scrollTop);
    for (const index of [1, 0]) {
      const button = page.locator(`${chip} button`).nth(index);
      // Clear of the tab bar and the bottom row, so that the click itself does not scroll.
      await button.evaluate(el => { el.scrollIntoView({ block: 'center' }); });
      const before = await offset();
      expect(before, 'chip starts more than 100 px from the top').toBeGreaterThan(100);
      console.log('SCROLL-START', screen, 'chip', index, before);
      if (info.project.use.hasTouch) await button.tap(); else await button.click();
      expect(Math.abs(await offset() - before), 'no jump').toBeLessThanOrEqual(1);
      await expect(button).toBeFocused();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
    }
    const combo = page.locator(`${dropdown} [role=combobox]`);
    await combo.scrollIntoViewIfNeeded();
    if (info.project.use.hasTouch) await combo.tap(); else await combo.click();
    const option = page.locator(`${dropdown} [role=option]`).last();
    const selected = await option.textContent();
    const before = await offset();
    expect(before, 'dropdown starts more than 100 px from the top').toBeGreaterThan(100);
    console.log('SCROLL-START', screen, 'dropdown', before);
    if (info.project.use.hasTouch) await option.tap(); else await option.click();
    await expect(combo).toContainText(selected!.trim());
    expect(Math.abs(await offset() - before), 'no jump').toBeLessThanOrEqual(1);
    await expect(combo).toBeFocused();
  });
}

for (const screen of ['solo', 'tournament', 'online'] as const) {
  test(`${screen} rule tabs and help use the gamepad without changing rules @desktop`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedPage(page, { preset: PRESETS.playerGold });
    const pad = await installMenuPad(page);
    await page.goto('/dist/index.html'); await openPlay(page);
    if (screen === 'online') { await clickTile(page, '#oc-friend'); await page.locator('#ol-rules button').last().click(); }
    else {
      await clickTile(page, `.modebtn[data-mode="${screen === 'solo' ? 'bot' : 'tournament'}"]`);
      await page.locator(screen === 'solo' ? '#m-rules-head' : '#t-fold-head').click();
      await page.locator(screen === 'solo' ? '#c-rules button' : '#t-rules button').last().click();
      if (screen === 'tournament') await page.locator('#t-rules-edit').click();
    }
    const tabs = page.locator('[id^=tabs-] [role=tab]:visible');   // the rule tabs; the lobby has two of its own (#3257)
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await tabs.first().focus();
    await expect(tabs.first()).toBeFocused();
    await pad.tap(15);
    await expect(tabs.nth(1)).toBeFocused(); await pad.tap(0);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(1)).toBeFocused();
    await tabs.nth(1).press('ArrowRight');
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(2)).toBeFocused();
    const prefix = screen === 'solo' ? 'cu-' : screen === 'tournament' ? 'tcu-' : 'olcu-';
    const help = page.locator(`#r-${prefix}catchup .helpbtn`);
    const before = await page.locator(`#${prefix}catchup .swt`).getAttribute('aria-checked');
    await help.focus(); await pad.tap(0);
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await expect(help).toBeFocused(); await pad.tap(1);
    await expect(help).toHaveAttribute('aria-expanded', 'false');
    await expect(help).toBeFocused();
    await expect(page.locator(`#${prefix}catchup .swt`)).toHaveAttribute('aria-checked', before!);
    if (screen === 'tournament') await expect(page.locator('#t-rules-pop')).toBeVisible();
  });
}

/** The solo setup on Custom with the environment tab open; the arena list shows a picture per row (#2815). */
async function openArenaRow(page: Page) {
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.locator('#m-rules-head').click();
  await page.locator('#c-rules button').last().click();
  await page.locator('#tab-cu-environment').click();
  const combo = page.locator('#cu-arena [role=combobox]'), options = page.locator('#cu-arena [role=option]');
  await combo.scrollIntoViewIfNeeded();
  return { combo, options, names: await options.locator('.dd-txt').allTextContents(), preview: page.locator('#pv-cu-arena') };
}

test('the arena list with pictures works with keyboard and gamepad @desktop', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedPage(page, { preset: PRESETS.playerGold });
  const pad = await installMenuPad(page);
  await page.goto('/dist/index.html'); await openPlay(page);
  const { combo, options, names, preview } = await openArenaRow(page);
  await combo.focus();
  await combo.press('Enter');
  await expect(page.locator('#cu-arena .dd-pic > canvas')).toHaveCount(9);
  await combo.press('End');
  await expect(combo).toHaveAttribute('aria-activedescendant', await options.last().getAttribute('id') ?? '');
  await combo.press('Enter');
  await expect(combo).toHaveText(names[9]);
  await expect(preview).toHaveClass(/is-random/);
  await expect(combo).toBeFocused();
  await combo.press(' '); await combo.press('Home'); await combo.press('Escape');
  await expect(combo).toHaveAttribute('aria-expanded', 'false');
  await expect(combo).toHaveText(names[9]);
  // Gamepad: A opens, up moves, A picks; B closes the list without a pick and stays on the screen.
  await pad.tap(0); await expect(combo).toHaveAttribute('aria-expanded', 'true');
  await pad.tap(12); await pad.tap(0);
  await expect(combo).toHaveText(names[8]);
  await expect(preview.locator('canvas')).toHaveAttribute('data-shows', '8/0');
  await expect(combo).toBeFocused();
  await pad.tap(0); await pad.tap(12); await pad.tap(1);
  await expect(combo).toHaveAttribute('aria-expanded', 'false');
  await expect(combo).toHaveText(names[8]);
  await expect(page.locator('#m-step2')).toBeVisible();
});

test('a gamepad changes the rule tab and the bar stays in view (#3181) @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedPage(page, { preset: PRESETS.playerGold });
  const pad = await installMenuPad(page);
  await page.goto('/dist/index.html'); await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.locator('#m-rules-head').click();
  await page.locator('#c-rules button').last().click();
  const environment = page.locator('#tab-cu-environment');
  const place = () => environment.evaluate(tab => {
    const area = tab.closest('.cv')!.getBoundingClientRect(), bar = tab.closest('.tab-head')!.getBoundingClientRect(), panel = document.getElementById(tab.getAttribute('aria-controls')!)!.getBoundingClientRect();
    return { bar: bar.top - area.top, gap: panel.top - bar.bottom };
  });
  await page.locator('#m-step2').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await page.locator('#tab-cu-basic').evaluate(el => { el.focus({ preventScroll: true }); });
  await pad.tap(15); await expect(environment).toBeFocused();
  const before = await place();
  expect(before.bar, 'the bar sticks').toBeLessThanOrEqual(1);
  await pad.tap(0);
  await expect(environment).toHaveAttribute('aria-selected', 'true'); await expect(environment).toBeFocused();
  const after = await place();
  expect(Math.abs(after.bar - before.bar), JSON.stringify({ before, after })).toBeLessThanOrEqual(3);
  expect(Math.abs(after.gap), JSON.stringify({ before, after })).toBeLessThanOrEqual(2);
});

test('the arena list with pictures works by touch @mobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedPage(page, { preset: PRESETS.playerGold });
  await page.goto('/dist/index.html'); await openPlay(page);
  const { combo, options, names, preview } = await openArenaRow(page);
  await combo.tap();
  await expect(page.locator('#cu-arena .dd-pic > canvas')).toHaveCount(9);
  // A tap on the picture itself picks its row.
  await options.nth(4).locator('.dd-pic').tap();
  await expect(combo).toHaveText(names[4]);
  await expect(combo).toHaveAttribute('aria-expanded', 'false');
  await expect(preview.locator('canvas')).toHaveAttribute('data-shows', '4/0');
});
