import { seedPage } from './boot-page';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { pickLang } from './settings-lang';
import { expectBooted } from './wait-for-state';
import { settleHome } from './menu-entry';

test.use({ locale: 'de-DE' });

// Icon-only buttons carry a tooltip. The labelled dock buttons (Umkleide, Erfolge) show their name and have none since the Lobby home (#1126).
const icons = ['m-replays1', 'm-news-icon', 'settings-button'];
const labelled = ['m-inv1', 'm-ach1'];
async function boot(page: Page) {
  await seedPage(page, { preset: PRESETS.playerGold });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist/index.html');
  await expectBooted(page);
  await page.evaluate(() => document.fonts.ready);
}
async function bounds(page: Page, button: Locator) {
  const b = (await button.boundingBox())!, tip = (await page.getByRole('tooltip').boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(tip.x).toBeGreaterThanOrEqual(8);
  expect(tip.y).toBeGreaterThanOrEqual(8);
  expect(tip.x + tip.width).toBeLessThanOrEqual(viewport.width - 8);
  expect(tip.y + tip.height).toBeLessThanOrEqual(viewport.height - 8);
  expect(tip.y + tip.height <= b.y || tip.y >= b.y + b.height || tip.x + tip.width <= b.x || tip.x >= b.x + b.width).toBe(true);
}

test('main icons: immediate hover, keyboard focus, names and viewport bounds @desktop @mobile', async ({ page, browserName }, info) => {
  await boot(page);
  for (const id of labelled) {
    const button = page.locator(`#${id}`);
    await expect(button).toHaveAccessibleName(/\S/);
    await button.focus();
    await expect(page.getByRole('tooltip')).toHaveCount(0);   // the visible label is the name
    await button.evaluate((node: HTMLElement) => node.blur());
  }
  for (const id of icons) {
    const button = page.locator(`#${id}`);
    await expect(button).not.toHaveAttribute('title');
    await expect(button).toHaveAccessibleName(/\S/);
    const name = id === 'm-news-icon' ? 'News' : (await button.getAttribute('aria-label'))!;
    if (!info.project.use.hasTouch) {
      // The handler must reveal the tooltip in the event turn, without a timer.
      const immediate = await button.evaluate(node => {
        node.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
        const tip = document.querySelector<HTMLElement>('.icon-tooltip:not([hidden])');
        return tip && getComputedStyle(tip).display !== 'none' ? tip.textContent : null;
      });
      expect(immediate).toBe(name);
      await bounds(page, button);
      await button.dispatchEvent('pointerleave', { pointerType: 'mouse' });
      await expect(page.getByRole('tooltip')).toHaveCount(0);
    }
    await button.focus();
    await expect(page.getByRole('tooltip')).toHaveText(name);
    await expect(page.getByRole('tooltip')).toBeVisible();
    await bounds(page, button);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await button.evaluate((node: HTMLElement) => node.blur());
  }
  // Native sequential focus, including Safari's macOS button navigation.
  const upright = info.project.use.viewport!.width < info.project.use.viewport!.height;   // News stands on top there, at the end of the row elsewhere (#3080)
  const [first, second] = upright ? ['#m-news-icon', '#m-replays1'] : ['#m-replays1', '#m-news-icon'];
  await page.locator(first).focus();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.locator(second)).toBeFocused();
  await expect(page.getByRole('tooltip')).toBeVisible();
});

test('main tooltips: translated locked text and cleanup on navigation @desktop @mobile', async ({ page }) => {
  await boot(page);
  await page.locator('#settings-button').click();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await pickLang(page, 'English');
  await page.locator('#m-settings-back').click();
  // The mouse stays where Back was, which is where the Settings icon is on the main screen. The engine sends that icon a `pointerenter` a few
  // milliseconds after the screen returns, and it would replace the Inventory tooltip when it lands after the focus below.
  await page.mouse.move(0, 0);
  await page.locator('#m-news-icon').focus();
  await expect(page.getByRole('tooltip')).toHaveText('News');
  await page.locator('#m-news-icon').press('Enter');
  await expect(page.locator('#m-news')).toBeVisible();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.locator('#settings-button').focus();
  await expect(page.getByRole('tooltip')).toHaveCount(0); // Settings on another screen is out of scope.
});

test('main tooltip touch never sticks after a tap @mobile', async ({ page }) => {
  await boot(page);
  const icon = page.locator('#m-replays1');
  await icon.focus();
  await expect(page.getByRole('tooltip')).toHaveText('Zuschauen');
  await settleHome(page);
  await icon.tap();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', true);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
});

test('home rail tooltip never covers the path to another rail icon @desktop', async ({ page }) => {
  await boot(page);
  for (const [width, height] of [[393, 727], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h && document.body.clientWidth === w && document.body.clientHeight === h, [width, height]);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    // The rail's entry animation (`.fly`) can still be pending after the resize, drawn at its first keyframe 60px to the right:
    // the measured centre of the right-hand icon then lies outside a 393px viewport and the pointer never enters it (#1416).
    await page.locator('.home-rail').evaluate(el => Promise.all(el.getAnimations({ subtree: true }).filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished)));
    const rail = page.locator('.home-rail button:visible');
    const ids = await rail.evaluateAll(nodes => nodes.map(node => node.id));
    expect(ids.length, `rail icons at ${width}×${height}`).toBeGreaterThan(1);
    for (const from of ids) for (const to of ids.filter(id => id !== from)) {
      const a = (await page.locator(`#${from}`).boundingBox())!, b = (await page.locator(`#${to}`).boundingBox())!;
      const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 }, end = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      await page.mouse.move(start.x, start.y);
      await expect(page.getByRole('tooltip'), `${from} at ${width}×${height}`).toBeVisible();
      await bounds(page, page.locator(`#${from}`));
      // Every point on the straight pointer path, inside the target icon, hits the target and not the open tooltip.
      const blocked = await page.evaluate(([s, e, target]) => {
        const hits: string[] = [];
        for (let i = 0; i <= 20; i++) {
          const x = s.x + (e.x - s.x) * i / 20, y = s.y + (e.y - s.y) * i / 20;
          const hit = document.elementFromPoint(x, y);
          if (hit?.closest('.icon-tooltip')) hits.push(`tooltip at ${Math.round(x)},${Math.round(y)}`);
        }
        const last = document.elementFromPoint(e.x, e.y);
        if (!last?.closest(`#${target}`)) hits.push(`target centre hits ${last?.className || last?.tagName}`);
        return hits;
      }, [start, end, to] as const);
      expect(blocked, `${from} → ${to} at ${width}×${height}`).toEqual([]);
      await page.mouse.move(end.x, end.y, { steps: 8 });
      await expect(page.getByRole('tooltip'), `${to} after moving from ${from}`).toHaveText(to === 'm-news-icon' ? 'News' : (await page.locator(`#${to}`).getAttribute('aria-label'))!);
    }
    await page.mouse.move(0, 0);
  }
});

test('main tooltip geometry survives narrow and short viewports @desktop @mobile', async ({ page }) => {
  await boot(page);
  for (const [width, height] of [[320, 568], [568, 320], [844, 240]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h && document.body.clientWidth === w && document.body.clientHeight === h, [width, height]);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    for (const id of ['m-replays1', 'm-news-icon', 'settings-button']) {
      const button = page.locator(`#${id}`);
      if (!(await button.isVisible())) continue;
      await button.focus();
      await expect(page.getByRole('tooltip'), `${id} at ${width}×${height}`).toBeVisible();
      await bounds(page, button);
      await page.keyboard.press('Escape');
      await button.evaluate((node: HTMLElement) => node.blur());
    }
  }
});
