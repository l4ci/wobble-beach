import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

// #1116: the panel's open and close run with animations ON here (the harness switches them off for pixel scenarios).
test.use({ locale: 'en-US' });

async function boot(page: Page) {
  await page.clock.setFixedTime(new Date('2026-11-16T12:00:00Z'));
  await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);   // it has no box of its own
}
const press = (page: Page, id: string) => page.evaluate(i => document.getElementById(i)!.click(), id);

test('a tap on a control while the panel opens counts @desktop @mobile', async ({ page }) => {
  await boot(page);
  // 60 ms in, the 200 ms opening is still running: the control under the pointer is the real one and its handler runs.
  const mid = await page.evaluate(async () => {
    document.getElementById('m-credits1')!.click();
    await new Promise(resolve => setTimeout(resolve, 60));
    const running = document.getElementById('cardwrap')!.getAnimations().length;
    const x = document.getElementById('m-credits-back')!.getBoundingClientRect();
    const hit = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
    const target = hit?.closest('#m-credits-back') ?? null;
    (target as HTMLElement | null)?.click();
    return { running, hit: target?.id ?? hit?.className ?? null };
  });
  expect(mid.running, 'the opening animation is still running at the tap').toBeGreaterThan(0);
  expect(mid.hit, 'the pointer reaches the X').toBe('m-credits-back');
  await expect(page.locator('#m-credits')).toBeHidden();
});

/**
 * Clicks `buttonId` and reads the closing copy in the same task it appears in. Back goes through the history, so the copy shows up a moment
 * after the click; a MutationObserver sees it before its first frame.
 */
const closeAndRead = (page: Page, buttonId: string) => page.evaluate(id => new Promise<{
  rect: { height: number }; pad: string; ribbon: string; scrollTop: number; openCards: number; strict: number; menuHasCopy: boolean;
}>((resolve, reject) => {
  const menu = document.getElementById('menu')!;
  const timer = setTimeout(() => reject(new Error('no closing copy appeared')), 3000);
  new MutationObserver((_records, observer) => {
    const ghost = menu.querySelector<HTMLElement>(':scope > .panel-ghost');
    if (!ghost) return;
    observer.disconnect(); clearTimeout(timer);
    resolve({
      rect: { height: ghost.getBoundingClientRect().height }, pad: getComputedStyle(ghost).paddingTop, ribbon: getComputedStyle(ghost.querySelector('.ptitle')!).display,
      scrollTop: ghost.querySelector<HTMLElement>('.cv-ghost')!.scrollTop, openCards: menu.querySelectorAll('.cv:not([hidden])').length,
      strict: document.querySelectorAll('.cv:not([hidden]) > .pclose').length, menuHasCopy: true,
    });
  }).observe(menu, { childList: true });
  document.getElementById(id)!.click();
}), buttonId);

test('the closing copy keeps the shape of a card without a title @desktop @mobile', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => document.getElementById('m-news-icon')!.click());
  await expect(page.locator('#m-news')).toBeVisible();
  await finishAnimations(page);
  const open = await page.evaluate(() => {
    const panel = document.getElementById('cardwrap')!;
    return { height: panel.getBoundingClientRect().height, pad: getComputedStyle(panel).paddingTop, ribbon: getComputedStyle(panel.querySelector('.ptitle')!).display };
  });
  expect(open.ribbon, 'the card has no ribbon').toBe('none');
  const ghost = await closeAndRead(page, 'm-news-back');
  expect(ghost.ribbon).toBe('none');
  expect(ghost.pad).toBe(open.pad);
  expect(Math.abs(ghost.rect.height - open.height)).toBeLessThan(1.5);
  expect(ghost.openCards, 'the copy is not an open card').toBe(0);
});

test('the closing copy keeps the scroll position of the card @desktop @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 300 });
  await boot(page);
  await press(page, 'm-credits1');
  await expect(page.locator('#m-credits')).toBeVisible();
  await finishAnimations(page);
  const top = await page.evaluate(() => { const card = document.getElementById('m-credits')!; card.scrollTop = card.scrollHeight; return card.scrollTop; });
  expect(top, 'the card scrolls').toBeGreaterThan(0);
  const ghost = await closeAndRead(page, 'm-credits-back');
  expect(Math.abs(ghost.scrollTop - top)).toBeLessThan(1.5);
  expect(ghost.strict, 'the copy cannot match the open-card selector').toBe(0);
  await expect(page.locator('#m-credits')).toBeHidden();
});

test('the copy leaves the page after the transition @desktop', async ({ page }) => {
  await boot(page);
  await press(page, 'm-credits1');
  await expect(page.locator('#m-credits')).toBeVisible();
  await finishAnimations(page);
  await closeAndRead(page, 'm-credits-back');
  await expect(page.locator('.panel-ghost')).toHaveCount(0, { timeout: 2000 });
});
