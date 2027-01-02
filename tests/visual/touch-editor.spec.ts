/** "Arrange controls" (#3247): the editor behind the touch settings, its refusals, and the places in a match. */
import { expect, test, type Locator, type Page } from '../support/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';
import { startMatch, openSettings, openPauseSettings, openPlay, openSetup, allowLocalModes } from './menu-entry';
import { clickTile } from '../support/play-panel';

const UPRIGHT = { width: 393, height: 851 }, SIDEWAYS = { width: 851, height: 393 };

async function boot(page: Page, overrides: Record<string, unknown> = {}): Promise<void> {
  // Seed once per tab: sessionStorage survives reloads, so a reload keeps what the editor saved.
  await seedPage(page, { preset: PRESETS.player, once: { storage: 'session', key: 'seeded' }, clear: true }, extra => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    Object.assign(settings, { touchFixed: true, touchAutoHide: false, touchJump: 'button' }, extra);
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, overrides);
  await page.setViewportSize(UPRIGHT);
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
}

async function openEditor(page: Page): Promise<void> {
  await openSettings(page, 'input');
  await page.click('#settings-arrange');
  await expect(page.locator('#m-touch')).toBeVisible();
}

const copy = (page: Page, control: string): Locator => page.locator(`#m-touch [data-te="${control}"]`);
async function centre(el: Locator): Promise<{ x: number; y: number }> {
  const box = (await el.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function drag(page: Page, el: Locator, x: number, y: number): Promise<void> {
  const from = await centre(el);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.up();
}
/** A turn of the phone and a reload place the controls one frame later. */
const near = async (el: Locator, expected: { x: number; y: number }): Promise<void> => {
  await expect.poll(async () => { const at = await centre(el); return Math.max(Math.abs(at.x - expected.x), Math.abs(at.y - expected.y)); }).toBeLessThan(3);
};
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('bv.touchLayout.v1') ?? 'null'));

test('a control is dragged, resized and refused on another one @mobile', async ({ page }) => {
  await boot(page);
  await openEditor(page);
  const jump = copy(page, 'jump'), standard = await centre(jump);
  await expect(copy(page, 'stick')).toBeVisible();
  await expect(copy(page, 'cross')).toBeHidden();

  await drag(page, jump, 300, 500);
  await near(jump, { x: 300, y: 500 });
  await expect(page.locator('#te-tag')).toBeVisible();

  const width = (await jump.boundingBox())!.width;
  await page.locator('#te-size').fill('150');
  expect((await jump.boundingBox())!.width).toBeCloseTo(width * 1.5, 0);
  await page.locator('#te-visibility').fill('25');
  await expect(jump).toHaveCSS('opacity', '0.25');

  const placed = await centre(jump), stick = await centre(copy(page, 'stick'));
  await drag(page, jump, stick.x, stick.y);
  await expect(page.locator('#te-toast')).toHaveClass(/on/);
  await near(jump, placed);
  expect(await centre(jump)).not.toEqual(standard);
});

test('mirror swaps the sides, reset restores, cancel saves nothing @mobile', async ({ page }) => {
  await boot(page);
  await openEditor(page);
  const stick = copy(page, 'stick'), jump = copy(page, 'jump');
  const before = { stick: await centre(stick), jump: await centre(jump) };
  await page.click('#te-mirror');
  await near(stick, { x: UPRIGHT.width - before.stick.x, y: before.stick.y });
  await near(jump, { x: UPRIGHT.width - before.jump.x, y: before.jump.y });
  await page.click('#te-reset');
  await near(stick, before.stick);
  await near(jump, before.jump);
  await drag(page, jump, 300, 500);
  await page.click('#te-cancel');
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#settings-arrange')).toBeFocused();
  expect(await stored(page)).toBeNull();
});

test('Try answers a finger and saves nothing @mobile', async ({ page }) => {
  await boot(page);
  await openEditor(page);
  await drag(page, copy(page, 'jump'), 300, 500);
  await page.click('#te-try');
  await expect(page.locator('.te-bar')).toBeHidden();
  await page.mouse.move(300, 500);
  await page.mouse.down();
  await expect(copy(page, 'jump')).toHaveClass(/pressed/);
  await page.mouse.up();
  await expect(copy(page, 'jump')).not.toHaveClass(/pressed/);
  await page.click('#te-back');
  await expect(page.locator('.te-bar')).toBeVisible();
  expect(await stored(page)).toBeNull();
});

test('Done keeps upright and sideways apart, over a reload and in the match @mobile', async ({ page }) => {
  await boot(page);
  await openEditor(page);
  await drag(page, copy(page, 'jump'), 300, 500);
  await page.setViewportSize(SIDEWAYS);
  const sideways = await centre(copy(page, 'jump'));
  await drag(page, copy(page, 'jump'), 700, 200);
  await page.setViewportSize(UPRIGHT);
  await near(copy(page, 'jump'), { x: 300, y: 500 });
  await page.click('#te-done');
  expect(Object.keys((await stored(page)).portrait)).toEqual(['jump']);
  expect(Object.keys((await stored(page)).landscape)).toEqual(['jump']);
  expect(sideways).not.toEqual({ x: 700, y: 200 });

  // A reload stays on the open screen: leave the settings first.
  await page.click('#m-settings-back');
  await page.reload();
  await expectBooted(page);
  await openEditor(page);
  await near(copy(page, 'jump'), { x: 300, y: 500 });
  await page.click('#te-cancel');
  await page.click('#m-settings-back');
  await startMatch(page);
  await expect(page.locator('#jumpbtn')).toBeVisible();
  await near(page.locator('#jumpbtn'), { x: 300, y: 500 });
});

test('stick mode "cross" arranges the cross, without a jump button @mobile', async ({ page }) => {
  await boot(page, { touchJump: 'stick' });
  await openEditor(page);
  await expect(copy(page, 'cross')).toBeVisible();
  await expect(copy(page, 'stick')).toBeHidden();
  await expect(copy(page, 'jump')).toBeHidden();
  await drag(page, copy(page, 'cross'), 200, 500);
  await near(copy(page, 'cross'), { x: 200, y: 500 });
});

/** The button is off but answers: a tap says the reason that stands under it (#3326). */
async function expectOff(page: Page, reason: string): Promise<void> {
  const arrange = page.locator('#settings-arrange');
  await expect(arrange).toHaveAttribute('aria-disabled', 'true');
  await expect(arrange).toHaveCSS('opacity', '0.45');
  await expect(page.locator('#settings-arrange-note')).toHaveText(reason);
  // `force`: Playwright counts aria-disabled as not enabled, a finger does not.
  await arrange.click({ force: true });
  await expect(page.locator('#toast')).toContainText(reason);
  await expect(page.locator('#m-touch')).toBeHidden();
}

for (const [name, settings, reason] of [
  ['floating controls', { touchFixed: false }, 'Switch on “Fixed controls” first: floating controls appear where your thumb is.'],
  ['auto-hide', { touchAutoHide: true }, 'Switch off “Auto-hide controls” first: hidden controls have no place to arrange.'],
] as const) {
  test(`with ${name} the entry is off and a tap says why @mobile`, async ({ page }) => {
    await boot(page, settings);
    await openSettings(page, 'input');
    await expectOff(page, reason);
  });
}

test('two people in a match switch the entry off, the home screen after it does not @mobile', async ({ page }) => {
  await boot(page);
  await page.setViewportSize({ width: 951, height: 669 });
  await allowLocalModes(page);
  await startMatch(page, '2p');
  await openPauseSettings(page, 'input');
  await expectOff(page, 'Not while two people are playing.');
  await page.click('#m-settings-back');
  await page.click('#p-main');
  await openSettings(page, 'input');
  await expect(page.locator('#settings-arrange')).toHaveAttribute('aria-disabled', 'false');
});

// The mode of the last card is stored: on the screens it says nothing about how many people are here (#3326).
for (const after of ['going back home', 'a reload'] as const) {
  test(`after choosing 1v1 and ${after} the editor opens from the home screen @mobile`, async ({ page }) => {
    await boot(page);
    await page.setViewportSize({ width: 951, height: 669 });
    await allowLocalModes(page);
    await openSetup(page, '2p');
    await page.click('#m-back');
    await page.click('#m-sub-back');
    if (after === 'a reload') {
      await page.reload();
      await expectBooted(page);
    }
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).mode)).toBe('2p');
    await openSettings(page, 'input');
    await expect(page.locator('#settings-arrange')).toHaveAttribute('aria-disabled', 'false');
    await page.click('#settings-arrange');
    await expect(page.locator('#m-touch')).toBeVisible();
  });
}

for (const [mode, start] of [
  ['a career match', async (page: Page) => {
    await page.locator('#mode-career').click();
    await page.locator('#m-career .career-opp[data-state="next"] button[data-career]').click();
  }],
  ['2v2 with one person', async (page: Page) => {
    await clickTile(page, '#mode-team-solo');
    await page.locator('#tm-go').click();
  }],
] as const) {
  test(`${mode} leaves the entry on in its pause @mobile`, async ({ page }) => {
    await boot(page);
    await openPlay(page);
    await start(page);
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await openPauseSettings(page, 'input');
    await expect(page.locator('#settings-arrange')).toHaveAttribute('aria-disabled', 'false');
  });
}

for (const where of ['home', 'a paused match'] as const) {
  test(`one system Back returns from the editor to the settings, from ${where} @mobile`, async ({ page }) => {
    await boot(page);
    if (where === 'home') await openSettings(page, 'input');
    else { await startMatch(page); await openPauseSettings(page, 'input'); }
    const arrange = page.locator('#settings-arrange');
    // Twice, the second time out of Try: the history stays as it was.
    for (const trying of [false, true]) {
      await arrange.click();
      if (trying) await page.click('#te-try');
      await page.goBack();
      await expect(page.locator('#m-touch')).toBeHidden();
      await expect(arrange).toBeVisible();
      await expect(arrange).toBeFocused();
    }
    await page.goBack();
    await expect(page.locator('#m-settings')).toBeHidden();
    await expect(page.locator(where === 'home' ? '#m-playbig' : '#p-resume')).toBeVisible();
  });
}

for (const [shape, viewport, target] of [['upright', UPRIGHT, { x: 300, y: 500 }], ['sideways', SIDEWAYS, { x: 700, y: 200 }]] as const) {
  test(`from a paused match the editor opens ${shape}, returns to the settings and counts after Resume @mobile`, async ({ page }) => {
    await boot(page);
    await page.setViewportSize(viewport);
    await startMatch(page);
    await openPauseSettings(page, 'input');
    const overview = page.locator('#p-overview'), score = await overview.textContent();
    const arrange = page.locator('#settings-arrange');
    for (const way of ['#te-cancel', '#te-done']) {
      await arrange.tap();
      await expect(page.locator('#m-touch')).toBeVisible();
      if (way === '#te-done') await drag(page, copy(page, 'jump'), target.x, target.y);
      await page.tap(way);
      await expect(page.locator('#m-touch')).toBeHidden();
      await expect(arrange).toBeFocused();
    }
    expect(await overview.textContent()).toBe(score);
    await page.tap('#m-settings-back');
    await page.tap('#p-resume');
    await expect(page.locator('#jumpbtn')).toBeVisible();
    await near(page.locator('#jumpbtn'), target);
  });
}

test('a turned phone during a drag changes neither shape @mobile', async ({ page }) => {
  await boot(page);
  await openEditor(page);
  const jump = copy(page, 'jump'), standard = await centre(jump);
  await page.mouse.move(standard.x, standard.y);
  await page.mouse.down();
  await page.mouse.move(300, 500, { steps: 3 });
  await page.setViewportSize(SIDEWAYS);
  await page.mouse.move(500, 250, { steps: 3 });
  await page.mouse.up();
  await page.click('#te-done');
  expect(await stored(page)).toEqual({ version: 1, landscape: {}, portrait: {} });
});

test('full site storage: Done still leaves, says so, and keeps the arrangement @mobile', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'bv.touchLayout.v1') throw new DOMException('full', 'QuotaExceededError');
      set.call(this, key, value);
    };
  });
  await openEditor(page);
  await drag(page, copy(page, 'jump'), 300, 500);
  await page.click('#te-done');
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#toast')).toBeVisible();
  await page.click('#settings-arrange');
  await near(copy(page, 'jump'), { x: 300, y: 500 });
});
