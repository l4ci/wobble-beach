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
  await press(page, 'm-shop1');   // the dock icon shows for a profile
  await shown(page, 'm-shop');
  await expect(page.locator('#shop-grid canvas[data-thumb]').first()).toBeAttached();
  await finishAnimations(page);
  const before = await page.evaluate(() => {
    const thumb = document.querySelector<HTMLCanvasElement>('#shop-grid canvas[data-thumb]')!;
    return thumb.getContext('2d')!.getImageData(0, 0, thumb.width, thumb.height).data.reduce((n, v, i) => n + (i % 4 === 3 && v > 0 ? 1 : 0), 0);
  });
  expect(before, 'the thumbnail is painted').toBeGreaterThan(0);
  const closing = await closeAndRead(page, 'shop-back');
  expect(closing.ink, 'the canvas was neither copied nor redrawn: its pixels are unchanged while closing').toBe(before);
});

test('a card opened during a close opens clean on its settled box @desktop @mobile', async ({ page }) => {
  await boot(page);
  await press(page, 'm-news-icon');
  await shown(page, 'm-news');
  await finishAnimations(page);
  // One task from the close to the new card, with the closing animations paused at 100 ms: no timer decides the window.
  const mid = await page.evaluate(async () => {
    const wait = (done: () => boolean) => new Promise<void>(resolve => { const check = (): void => { if (done()) resolve(); else requestAnimationFrame(check); }; check(); });
    const panel = document.getElementById('cardwrap')!;
    document.getElementById('m-news-back')!.click();
    await wait(() => panel.classList.contains('is-closing'));
    for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100; }
    const markBefore = panel.classList.contains('is-closing');
    document.getElementById('settings-button')!.click();
    await wait(() => !document.getElementById('m-settings')!.hidden);
    return { markBefore, markAfter: panel.classList.contains('is-closing'), box: [panel.offsetLeft, panel.offsetTop, panel.offsetWidth, panel.offsetHeight], animating: panel.getAnimations().length };
  });
  expect(mid.markBefore, 'the close is running when Settings opens').toBe(true);
  expect(mid.markAfter, 'the close ends when a card opens').toBe(false);
  expect(mid.animating, 'the new card opens with its own transition').toBeGreaterThan(0);
  await finishAnimations(page);
  const settled = await page.evaluate(() => { const panel = document.getElementById('cardwrap')!; return [panel.offsetLeft, panel.offsetTop, panel.offsetWidth, panel.offsetHeight]; });
  expect(mid.box, 'layout box while opening equals the settled box').toEqual(settled);
});

// The dim behind the panel fades with it (decision on #1116): in over the opening, out over the close, also with reduced motion.
const dimNow = (page: Page, kind: 'brand' | 'plain') => page.evaluate(k => {
  const menu = document.getElementById('menu')!;
  if (k === 'brand') return Number(getComputedStyle(menu, '::before').opacity);
  return Number(getComputedStyle(menu).backgroundColor.match(/[\d.]+/g)![3] ?? 1) / 0.55;
}, kind);

for (const [name, open, shownId, back, kind] of [['home-backed (Credits)', 'm-credits1', 'm-credits', 'm-credits-back', 'brand'], ['plain (Shop)', 'm-shop1', 'm-shop', 'shop-back', 'plain']] as const) {
  test(`the dim of a ${name} card fades in and out at a fixed time @desktop @mobile`, async ({ page }) => {
    await boot(page);
    await page.evaluate(id => { document.getElementById(id)!.click(); for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100; } }, open);
    await shown(page, shownId);
    const opening = await dimNow(page, kind);
    expect(opening, 'the dim is part way in at 100 ms of the opening').toBeGreaterThan(0.05);
    expect(opening).toBeLessThan(0.99);
    await finishAnimations(page);
    expect(await dimNow(page, kind), 'the dim is fully in once the opening is done').toBeGreaterThan(0.99);
    // Close: pause the out animation in the task where the mark appears.
    await page.evaluate(id => new Promise<void>(resolve => {
      const panel = document.getElementById('cardwrap')!;
      new MutationObserver((_r, observer) => { if (!panel.classList.contains('is-closing')) return; observer.disconnect(); requestAnimationFrame(() => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100; } resolve(); }); }).observe(panel, { attributes: true, attributeFilter: ['class'] });
      document.getElementById(id)!.click();
    }), back);
    const closing = await dimNow(page, kind);
    expect(closing, 'the dim is part way out at 100 ms of the close').toBeGreaterThan(0.05);
    expect(closing).toBeLessThan(0.99);
    // The fading dim takes no input: the home screen behind answers, and a tap on the dim starts no second close or history step.
    const behind = await page.evaluate(() => {
      const play = document.getElementById('m-playbig')!.getBoundingClientRect();
      const hit = document.elementFromPoint(play.left + play.width / 2, play.top + play.height / 2);
      return { onPlay: !!hit?.closest('#m-playbig'), entries: history.length, hash: location.hash };
    });
    expect(behind.onPlay, 'the play button behind the dim receives the pointer').toBe(true);
    await page.mouse.click(4, 4);
    const after = await page.evaluate(() => ({ entries: history.length, hash: location.hash, closing: document.getElementById('cardwrap')!.classList.contains('is-closing') }));
    expect(after.entries).toBe(behind.entries);
    expect(after.hash).toBe(behind.hash);
    expect(after.closing, 'the one close is still the only close').toBe(true);
  });
}

test('with reduced motion the dim still fades while the panel only cross-fades @desktop @mobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await boot(page);
  const names = await page.evaluate(() => {
    document.getElementById('m-credits1')!.click();
    return { panel: document.getElementById('cardwrap')!.getAnimations().map(a => (a as CSSAnimation).animationName), all: document.getAnimations().map(a => (a as CSSAnimation).animationName) };
  });
  expect(names.panel).toEqual(['panel-fade']);
  expect(names.all, 'the dim animation runs with reduced motion').toContain('dim-in-op');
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
