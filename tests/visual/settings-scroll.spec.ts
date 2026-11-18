import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

async function openSettings(page: Page) {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.goto('/dist/index.html');
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
  // No tab panel overflows at any real device height any more (Input, the tallest panel with these presets, has no scroller at 390, 320, 280, 240 or 200 high;
  // WebKit has no haptics row to test there), so the scroll and focus keeping is only reachable in a viewport this short.
  await page.setViewportSize({ width: 720, height: 160 });
  await page.locator('#settings-button').click();
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
}

/** The settings card's scroller: the nearest ancestor of the host that overflows. */
function scrollerTop(page: Page, hostId: string) {
  return page.evaluate(id => {
    for (let n = document.getElementById(id)!.parentElement; n; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 1 && getComputedStyle(n).overflowY !== 'visible') return n.scrollTop;
    }
    return -1;
  }, hostId);
}

test('toggling a Settings switch keeps scroll position and focus @desktop @mobile', async ({ page }) => {
  await openSettings(page);
  for (const [id, tab] of [['c-purist', 'general'], ['c-sound', 'sound']]) {
    await page.click(`#settings-tab-${tab}`);
    const sw = page.locator(`#${id} .swt`);
    await sw.focus();
    await page.evaluate(hostId => {
      for (let n = document.getElementById(hostId)!.parentElement; n; n = n.parentElement) {
        if (n.scrollHeight > n.clientHeight + 1 && getComputedStyle(n).overflowY !== 'visible') { n.scrollTop = Math.floor(n.scrollHeight / 3); return; }
      }
    }, id);
    const before = await scrollerTop(page, id);
    expect(before).toBeGreaterThan(0);
    const checked = await sw.getAttribute('aria-checked');
    await page.keyboard.press('Space');
    await expect(page.locator(`#${id} .swt`)).not.toHaveAttribute('aria-checked', checked!);
    expect(await scrollerTop(page, id)).toBe(before);
    await expect(page.locator(`#${id} .swt`)).toBeFocused();
  }
});
