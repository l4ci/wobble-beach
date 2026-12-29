import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations, SCENARIOS } from './scenarios';
import { openPlay, openSetup } from './menu-entry';

async function boot(page: Page, preset = PRESETS.player) {
  await seedPage(page, { preset });
  await page.goto('/dist/index.html');
  // The gear mounts hidden in wire(); boot() awaits storage, quests and mark decodes before the start menu shows it and drops this loader (#2138).
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}

async function gearBounds(page: Page) {
  const gear = page.locator('#settings-button');
  await expect(gear).toBeVisible();
  const box = await gear.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBe(32);
  expect(box!.height).toBe(32);
  return box!;
}

test('shared settings native Enter and Space preserve setup and restore focus @desktop', async ({ page }) => {
  await boot(page);
  const gear = page.locator('#settings-button');
  await expect(gear).toHaveCount(1);
  await expect(page.locator('#m-settings1, #m-settings2')).toHaveCount(0);
  await expect(gear).toHaveAccessibleName(/Einstellungen|Settings/);
  // On the home the gear ends the icon row and grows with it (#3080); everywhere else it is 32 px.
  const home = (await gear.boundingBox())!;
  const k = await page.evaluate(() => Number.parseFloat(document.getElementById('app-controls')!.style.getPropertyValue('--home-k')) || 1);
  expect(Math.abs(home.width - 32 * k), 'the gear follows the home factor').toBeLessThanOrEqual(0.05);
  for (const key of ['Enter', 'Space']) {
    await gear.focus(); await page.keyboard.press(key);
    await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
    await expect(gear).toBeHidden();
    await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', true);
    await page.click('#m-settings-back');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await page.waitForTimeout(60);   // negative, real wait for the menu's 30 ms refocus timer: toBeFocused alone could pass before it moves focus away
    await expect(gear).toBeFocused();
  }
  await page.click('#m-playbig'); await finishAnimations(page);
  // The play screen's Back X holds the corner (#2309) and the gear sits left of it, 8 px (the toolbar gap) from its edge. The X is a zoomed
  // menu control, the gear is not, so the step is no fixed multiple of the factor (#2584): the invariant is the 8 px gap in window pixels.
  const onPlay = await gearBounds(page);
  expect(onPlay.x, 'gear steps left').toBeLessThan(home.x);
  const back = (await page.locator('#m-sub-back').boundingBox())!;
  expect(back.x - (onPlay.x + onPlay.width), 'gap between the gear and the Back X').toBeCloseTo(8, 0);
  await clickTile(page, '.modebtn[data-mode="bot"]'); await finishAnimations(page);
  const setup = await gearBounds(page);
  expect(setup, 'the corner of the setup').toEqual({ ...onPlay, x: page.viewportSize()!.width - 12 - 32 });
  await gear.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await page.click('#m-settings-back');
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', true);
});

test('shared settings native touch stays in visible viewport and leaves the scene unobstructed @mobile', async ({ page }) => {
  await boot(page);
  const gear = page.locator('#settings-button');
  await expect(gear).toHaveCount(1);
  await expect(page.locator('#m-settings1, #m-settings2')).toHaveCount(0);
  for (const size of [{ width: 393, height: 720 }, { width: 720, height: 393 }]) {
    await page.setViewportSize(size);
    const box = await gearBounds(page);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width - 11);
    expect(box.y).toBeGreaterThanOrEqual(12);
    const topmost = await gear.evaluate(el => {
      const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    expect(topmost).toBe(true);
    await gear.tap(); await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
    await page.locator('#m-settings-back').tap(); await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  }
});

async function titleClear(page: Page, selector: string) {
  // Polled: under load the card can still be opening (scale) when the check starts; a real overlap stays and fails at the timeout.
  await expect.poll(() => page.locator(selector).evaluate(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const textRects: DOMRect[] = [];
    while (walker.nextNode()) {
      const range = document.createRange(); range.selectNodeContents(walker.currentNode);
      textRects.push(...range.getClientRects());
    }
    return [...document.querySelectorAll('#app-controls button, .pclose')].filter(button => {
      const b = button as HTMLButtonElement, r = b.getBoundingClientRect();
      return !b.disabled && r.width > 0 && r.height > 0 && textRects.some(title => title.left < r.right && title.right > r.left && title.top < r.bottom && title.bottom > r.top);
    }).map(button => button.id);
  })).toEqual([]);
}

/** The card's X (#m-back, or another close control) is clear of every shared app control and is the topmost element at its centre, so a tap closes the card. */
async function closeClear(page: Page, selector = '#m-back') {
  await expect.poll(() => page.locator(selector).evaluate(el => {
    const x = el.getBoundingClientRect();
    const covered = [...document.querySelectorAll('#app-controls button')].filter(button => {
      const r = button.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && x.left < r.right && x.right > r.left && x.top < r.bottom && x.bottom > r.top;
    }).map(button => button.id);
    const hit = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
    return { covered, topmost: !!hit && el.contains(hit) };
  })).toEqual({ covered: [], topmost: true });
}

test('match setup on a tall phone keeps the X clear of the toolbar (two players, custom rules) @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await page.evaluate(() => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = q => q === '(any-hover:hover)' ? { ...mm(q), matches: true } as MediaQueryList : mm(q);
  });
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="2p"]'); await finishAnimations(page);
  await expect(page.locator('#settings-button')).toBeVisible();
  await titleClear(page, '#m-vs'); await titleClear(page, '#m-title'); await closeClear(page);
  await page.click('#c-rules > :nth-child(2)'); await finishAnimations(page);
  await expect(page.locator('#r-cu-touch')).toBeVisible();
  await titleClear(page, '#m-vs'); await titleClear(page, '#m-title'); await closeClear(page);
  await page.locator('#m-back').click();
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
});

test('tournament setup on a tall phone keeps its close control clear of the toolbar @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="tournament"]'); await finishAnimations(page);
  await expect(page.locator('#settings-button')).toBeVisible();
  // In a tournament the match itself never opens match setup (input-assignments.ts goes back to the bracket); its setup is #m-tour.
  await closeClear(page, '#t-back');
  await page.locator('#t-back').click();
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
});

test('shared settings reserves the corner beside setup and pause titles in short landscape @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 240 });
  await boot(page);
  await openSetup(page); await finishAnimations(page);
  // Match setup is a card (#1441): neither its VS bar nor its ribbon title sits under the toolbar or the card's X.
  await titleClear(page, '#m-vs'); await titleClear(page, '#m-title'); await closeClear(page);
  // A short screen narrows the card instead of pushing it down: the X stays clear on a smaller landscape phone too.
  await page.setViewportSize({ width: 667, height: 375 }); await finishAnimations(page);
  await titleClear(page, '#m-title'); await closeClear(page);
  await page.setViewportSize({ width: 844, height: 240 }); await finishAnimations(page);
  await page.click('#m-play');
  // In a match the toolbar is the single menu button; the cog moved into the pause list.
  await expect(page.locator('#settings-button')).toBeHidden();
  const menu = (await page.locator('#menubtn').boundingBox())!;
  expect(menu.width).toBe(32); expect(menu.height).toBe(32);
  await page.click('#menubtn'); await finishAnimations(page);
  await titleClear(page, '#m-pause .ptitle');   // the pause is a board with its own ribbon (#1204)
});


test('shared settings and menu leave the native tilt permission action clear @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 720 });
  await page.addInitScript(() => {
    class OrientationEvent extends Event {
      static async requestPermission() { return 'granted'; }
    }
    Object.defineProperty(window, 'DeviceOrientationEvent', { configurable: true, value: OrientationEvent });
  });
  const settings = JSON.parse(PRESETS.player['bv.settings']);
  settings.devs = ['tilt', 'arrows'];
  settings.inputPreferences = { version: 1, choices: { 'profile:prof0001': ['tilt'] }, recovery: {}, deleted: [] };
  await boot(page, { ...PRESETS.player, 'bv.settings': JSON.stringify(settings) });
  await openSetup(page); await page.click('#m-play');
  const permission = page.locator('#tiltperm');
  await expect(permission).toBeVisible();
  const overlaps = await permission.evaluate(el => {
    const p = el.getBoundingClientRect();
    return [...document.querySelectorAll('#app-controls button')].filter(button => {
      const r = button.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && p.left < r.right && p.right > r.left && p.top < r.bottom && p.bottom > r.top;
    }).map(button => button.id);
  });
  expect(overlaps).toEqual([]);
  await permission.tap();
  await expect(permission).toBeHidden();
});

test('shared settings result controls remain clear of the award notice @mobile', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.twoPlayers, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await SCENARIOS.find(scenario => scenario.name === 'game-over-mobile')!.run(page);
  await expect(page.locator('#toast')).toHaveClass(/show/);
  const covered = await page.evaluate(() => {
    const note = document.getElementById('toast')!.getBoundingClientRect();
    return ['menubtn', 'settings-button'].filter(id => {
      const r = document.getElementById(id)!.getBoundingClientRect();
      return Math.min(r.right, note.right) > Math.max(r.left, note.left)
        && Math.min(r.bottom, note.bottom) > Math.max(r.top, note.top);
    });
  });
  expect(covered).toEqual([]);
  const result = await page.evaluate(() => window.__wbDebug!.online.world().score);
  await page.locator('#settings-button').tap();
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await page.locator('#m-settings-back').tap();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#gameover')).toHaveJSProperty('hidden', false);
  expect(await page.evaluate(() => window.__wbDebug!.online.world().phase)).toBe('over');
  expect(await page.evaluate(() => window.__wbDebug!.online.world().score)).toEqual(result);
});
