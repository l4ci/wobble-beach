import { clickTile } from '../support/play-panel';
import { expect, test, type Page } from '@playwright/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { openPlay } from './menu-entry';

// #2940: the reactions are the device's own emojis. Test builds draw the text signs, so the reference images do not depend
// on the emoji font of a system; `?wbemoji=1` shows the real emojis here.
const EMOJIS = ['👍', '😂', '🤝', '😢', '👋', '🎯'], SIGNS = ['+1', ':D', 'GG', ':(', 'Hi', '(o)'];

async function openWheel(page: Page, query: string): Promise<void> {
  await seedPage(page, { preset: PRESETS.player });
  await page.clock.install();
  await page.goto(`/dist/index.html?wbdebug=1${query}`);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect.poll(async () => {
    await page.clock.runFor(500);
    return page.evaluate(() => window.__wbDebug!.online.world().phase);
  }, { timeout: 20_000 }).toBe('play');
  await page.locator('#react-btn').tap();
  await expect(page.locator('.reaction-wheel.touch:not([hidden])')).toBeVisible();
}
const slots = (page: Page) => page.locator('.reaction-wheel.touch .reaction-slot');

test('the wheel shows the emojis of the device, each inside its slot @mobile', async ({ page }) => {
  await openWheel(page, '&wbemoji=1');
  await expect(slots(page)).toHaveText(EMOJIS);
  await expect(page.locator('.reaction-slot.sign')).toHaveCount(0);
  for (const { text, slot } of await slots(page).evaluateAll(all => all.map(el => {
    const range = document.createRange(); range.selectNodeContents(el);
    const box = (r: DOMRect) => ({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
    return { text: box(range.getBoundingClientRect()), slot: box(el.getBoundingClientRect()) };
  }))) {
    expect(text.x0).toBeGreaterThan(slot.x0); expect(text.x1).toBeLessThan(slot.x1);
    expect(text.y0).toBeGreaterThan(slot.y0); expect(text.y1).toBeLessThan(slot.y1);
    expect(text.x1 - text.x0).toBeGreaterThan(24);
  }
});

test('without colour emojis the wheel shows the text signs @mobile', async ({ page }) => {
  await openWheel(page, '');
  await expect(slots(page)).toHaveText(SIGNS);
  await expect(page.locator('.reaction-wheel.touch .reaction-slot.sign')).toHaveCount(6);
});
