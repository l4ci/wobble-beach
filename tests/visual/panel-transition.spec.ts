import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

// #1116: the real panel plays its own 200 ms close, with animations ON here (the harness switches them off for pixel scenarios).
// tests/ui-library/panel-transition.spec.ts reads the animation names, durations and reduced-motion variant in the library frame (chromium only);
// this file covers the same panel in the real game and runs in webkit and the mobile projects too: Back goes through the history and the shop
// thumbnails are canvases, and both differ per engine.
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
const shown = (page: Page, id: string) => expect(page.locator(`#${id}`)).toHaveJSProperty('hidden', false);

test('a tap on a control while the panel opens counts @desktop @mobile', async ({ page }) => {
  await boot(page);
  // Pause the opening at 60 ms in the task that starts it, so no timer decides the window.
  await page.evaluate(() => {
    document.getElementById('m-credits1')!.click();
    for (const a of document.getElementById('cardwrap')!.getAnimations()) { a.pause(); a.currentTime = 60; }
  });
  await shown(page, 'm-credits');
  const mid = await page.evaluate(() => {
    const running = document.getElementById('cardwrap')!.getAnimations().length;
    const x = document.getElementById('m-credits-back')!.getBoundingClientRect();
    const hit = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)?.closest('#m-credits-back') ?? null;
    (hit as HTMLElement | null)?.click();
    return { running, hit: hit?.id ?? null };
  });
  expect(mid.running, 'the opening is paused mid-way, not finished').toBeGreaterThan(0);
  expect(mid.hit, 'the pointer reaches the X').toBe('m-credits-back');
  await expect(page.locator('#m-credits')).toBeHidden();
});

type Closing = { box: number; pad: string; ribbon: string; cardDisplay: string; scrollTop: number; openCards: number; strict: number; inert: boolean; ink: number };
/**
 * Clicks `buttonId` and reads the panel in the task where `.is-closing` is set. Back goes through the history, so the close starts a moment
 * after the click; a MutationObserver sees it before its first frame.
 */
const closeAndRead = (page: Page, buttonId: string) => page.evaluate(id => new Promise<Closing>((resolve, reject) => {
  const panel = document.getElementById('cardwrap')!;
  const timer = setTimeout(() => reject(new Error('the panel never started to close')), 3000);
  new MutationObserver((_records, observer) => {
    if (!panel.classList.contains('is-closing')) return;
    observer.disconnect(); clearTimeout(timer);
    // The next frame callback runs after every microtask of the close (the title restore) and before the first paint.
    requestAnimationFrame(() => {
    const card = panel.querySelector<HTMLElement>(':scope > .cv[style*="display"]')!;
    const thumb = card.querySelector<HTMLCanvasElement>('canvas[data-thumb]');
    const ink = thumb ? thumb.getContext('2d')!.getImageData(0, 0, thumb.width, thumb.height).data.reduce((n, v, i) => n + (i % 4 === 3 && v > 0 ? 1 : 0), 0) : -1;
    resolve({
      box: panel.offsetHeight, pad: getComputedStyle(panel).paddingTop, ribbon: getComputedStyle(panel.querySelector('.ptitle')!).display,
      cardDisplay: getComputedStyle(card).display, scrollTop: card.scrollTop, openCards: document.querySelectorAll('.cv:not([hidden])').length,
      strict: document.querySelectorAll('.cv:not([hidden]) > .pclose').length, inert: panel.inert && getComputedStyle(panel).pointerEvents === 'none', ink,
    });
    });
  }).observe(panel, { attributes: true, attributeFilter: ['class'] });
  document.getElementById(id)!.click();
}), buttonId);

test('a card without a title closes on the same panel @desktop @mobile', async ({ page }) => {
  await boot(page);
  await press(page, 'm-news-icon');
  await shown(page, 'm-news');
  await finishAnimations(page);
  const open = await page.evaluate(() => {
    const panel = document.getElementById('cardwrap')!;
    return { box: panel.offsetHeight, pad: getComputedStyle(panel).paddingTop, ribbon: getComputedStyle(panel.querySelector('.ptitle')!).display };
  });
  expect(open.ribbon, 'the card has no ribbon').toBe('none');
  const closing = await closeAndRead(page, 'm-news-back');
  expect(closing.ribbon).toBe('none');
  expect(closing.pad).toBe(open.pad);
  expect(Math.abs(closing.box - open.box)).toBeLessThan(1.5);
  expect(closing.cardDisplay, 'the closed card is still drawn').not.toBe('none');
  expect(closing.openCards, 'no card counts as open').toBe(0);
  expect(closing.strict, 'no open-card selector matches').toBe(0);
  expect(closing.inert, 'the panel takes no input').toBe(true);
});

test('a scrolled card keeps its scroll position while it closes @desktop @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 300 });
  await boot(page);
  await press(page, 'm-credits1');
  await shown(page, 'm-credits');
  await finishAnimations(page);
  const top = await page.evaluate(() => { const card = document.getElementById('m-credits')!; card.scrollTop = card.scrollHeight; return card.scrollTop; });
  expect(top, 'the card scrolls').toBeGreaterThan(0);
  const closing = await closeAndRead(page, 'm-credits-back');
  expect(Math.abs(closing.scrollTop - top)).toBeLessThan(1.5);
  await expect(page.locator('#m-credits')).toBeHidden();
});

test('the shop thumbnails keep their pixels while the shop closes @desktop @mobile', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => { const shop = document.getElementById('m-shop1')!; shop.hidden = false; shop.click(); });
  await shown(page, 'm-shop');
  await expect(page.locator('#shop-grid canvas[data-thumb]').first()).toBeAttached();
  await finishAnimations(page);
  const before = await page.evaluate(() => {
    const thumb = document.querySelector<HTMLCanvasElement>('#shop-grid canvas[data-thumb]')!;
    return thumb.getContext('2d')!.getImageData(0, 0, thumb.width, thumb.height).data.reduce((n, v, i) => n + (i % 4 === 3 && v > 0 ? 1 : 0), 0);
  });
  expect(before, 'the thumbnail is painted').toBeGreaterThan(0);
  const closing = await closeAndRead(page, 'shop-back');
  expect(closing.ink, 'the same canvas, so the same pixels').toBe(before);
});

test('a card opened during a close opens clean on its settled box @desktop @mobile', async ({ page }) => {
  await boot(page);
  await press(page, 'm-news-icon');
  await shown(page, 'm-news');
  await finishAnimations(page);
  await closeAndRead(page, 'm-news-back');
  // The close is still running: open Settings (a card on the home screen) now.
  const mid = await page.evaluate(async () => {
    document.getElementById('settings-button')!.click();
    await new Promise<void>(resolve => { const check = (): void => { if (document.getElementById('m-settings')!.hidden) requestAnimationFrame(check); else resolve(); }; check(); });
    const panel = document.getElementById('cardwrap')!;
    return { closing: panel.classList.contains('is-closing'), box: [panel.offsetLeft, panel.offsetTop, panel.offsetWidth, panel.offsetHeight], animating: panel.getAnimations().length };
  });
  expect(mid.closing, 'the close ends when a card opens').toBe(false);
  expect(mid.animating, 'the new card opens with its own transition').toBeGreaterThan(0);
  await finishAnimations(page);
  const settled = await page.evaluate(() => { const panel = document.getElementById('cardwrap')!; return [panel.offsetLeft, panel.offsetTop, panel.offsetWidth, panel.offsetHeight]; });
  expect(mid.box, 'layout box while opening equals the settled box').toEqual(settled);
});

test('the closing class leaves the panel after the transition @desktop', async ({ page }) => {
  await boot(page);
  await press(page, 'm-credits1');
  await shown(page, 'm-credits');
  await finishAnimations(page);
  await closeAndRead(page, 'm-credits-back');
  await expect(page.locator('#cardwrap.is-closing')).toHaveCount(0, { timeout: 2000 });
  await expect(page.locator('#cardwrap')).not.toHaveAttribute('aria-hidden', 'true');
});
