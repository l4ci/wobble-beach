import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { boot as bootGame, fireFallback, holdFallback, holdResizeObservers, releaseResizeObservers, settle } from './panel-boot';
import { PANEL_CLOSE_FALLBACK_MS } from '../../src/ui/panel-close';
import { finishAnimations } from './scenarios';
import { BOOT_TIMEOUT_MS, expectBooted } from './wait-for-state';

// #1116: the real panel plays its own 200 ms close, with animations ON here (the harness switches them off for pixel scenarios).
// tests/ui-library/panel-transition.spec.ts reads the animation names, durations and reduced-motion variant in the library frame (chromium only);
// this file covers the same panel in the real game and runs in webkit and the mobile projects too: Back goes through the history and the shop
// thumbnails are canvases, and both differ per engine.
test.use({ locale: 'en-US' });

async function boot(page: Page) {
  await bootGame(page);
  await expectBooted(page);   // it has no box of its own
  await page.evaluate(() => {
    (window as unknown as CreditsWindow).__openCredits = () => new Promise<void>(resolve => {
      location.hash = '#/credits';
      const check = (): void => { if (document.getElementById('m-credits')!.hidden) requestAnimationFrame(check); else resolve(); };
      check();
    });
  });
}
const press = (page: Page, id: string) => page.evaluate(i => document.getElementById(i)!.click(), id);
const shown = (page: Page, id: string) => expect(page.locator(`#${id}`)).toHaveJSProperty('hidden', false);
/** Credits left the home screen (#1233); its route still opens the home-backed card from home. `__openCredits` (installed by boot) resolves
 * once the card shows, so a caller can pause the opening in the same task: getAnimations() flushes the style and the caller sets every currentTime. */
type CreditsWindow = Window & { __openCredits(): Promise<void> };
const openCredits = (page: Page) => page.evaluate(() => (window as unknown as CreditsWindow).__openCredits());

test('a tap on a control while the panel opens counts @desktop @mobile', async ({ page }) => {
  await boot(page);
  // Pause the opening at 60 ms in the task that starts it, so no timer decides the window.
  await page.evaluate(async () => {
    await (window as unknown as CreditsWindow).__openCredits();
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
  // The onboarding card keeps the shared ribbon title empty (each view owns its h1); finishing it leaves for the home screen, which writes the home title.
  await bootGame(page, PRESETS.empty);
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
  await press(page, 'ob-new');
  await page.fill('#ob-name', 'Panel');
  await settle(page, 'm-onboard');
  const open = await page.evaluate(() => {
    const panel = document.getElementById('cardwrap')!;
    return { box: panel.offsetHeight, pad: getComputedStyle(panel).paddingTop, ribbon: getComputedStyle(panel.querySelector('.ptitle')!).display };
  });
  expect(open.ribbon, 'the card has no ribbon').toBe('none');
  const closing = await closeAndRead(page, 'ob-go');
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
  await openCredits(page);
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
  await holdFallback(page);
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

for (const [name, open, shownId, back, kind] of [['home-backed (Credits)', '#/credits', 'm-credits', 'm-credits-back', 'brand'], ['plain (Shop)', 'm-shop1', 'm-shop', 'shop-back', 'plain']] as const) {
  test(`the dim of a ${name} card fades in and out at a fixed time @desktop @mobile`, async ({ page }) => {
    await boot(page);
    await holdFallback(page);   // the close is paused at 100 ms: no real timer may end it first
    await page.evaluate(async how => {
      if (how === '#/credits') await (window as unknown as CreditsWindow).__openCredits(); else document.getElementById(how)!.click();
      for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100; }
    }, open);
    await shown(page, shownId);
    const opening = await dimNow(page, kind);
    expect(opening, 'the dim is part way in at 100 ms of the opening').toBeGreaterThan(0.05);
    expect(opening).toBeLessThan(0.99);
    await finishAnimations(page);
    expect(await dimNow(page, kind), 'the dim is fully in once the opening is done').toBeGreaterThan(0.99);
    // Close: one task from the click to the reads, with the out animations paused where the mark appears, so no timer decides the result.
    const closing = await page.evaluate(({ id, k }) => new Promise<{ level: number; onPlay: boolean; entries: number; hash: string; entriesAfter: number; hashAfter: string; stillClosing: boolean }>(resolve => {
      const panel = document.getElementById('cardwrap')!, menu = document.getElementById('menu')!;
      const level = (): number => k === 'brand' ? Number(getComputedStyle(menu, '::before').opacity) : Number(getComputedStyle(menu).backgroundColor.match(/[\d.]+/g)![3] ?? 1) / 0.55;
      new MutationObserver((_r, observer) => {
        if (!panel.classList.contains('is-closing')) return;
        observer.disconnect();
        // WebKit lists the scrim's pseudo-element animation only after the first style update following the mark, which can come after the
        // first frame callback: wait until the dim animation exists, or the pause misses it and the dim reads 1.
        const dim = k === 'brand' ? 'dim-out-op' : 'dim-out';
        const pause = (): void => {
          if (!document.getAnimations().some(a => (a as CSSAnimation).animationName === dim)) { requestAnimationFrame(pause); return; }
          for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100; }
          const play = document.getElementById('m-playbig')!.getBoundingClientRect();
          const hit = document.elementFromPoint(play.left + play.width / 2, play.top + play.height / 2);
          const before = { level: level(), onPlay: !!hit?.closest('#m-playbig'), entries: history.length, hash: location.hash };
          // A tap on the fading dim, the way #1142 reads it (press and click on the overlay): no second close, no history step.
          menu.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          menu.click();
          resolve({ ...before, entriesAfter: history.length, hashAfter: location.hash, stillClosing: panel.classList.contains('is-closing') });
        };
        requestAnimationFrame(pause);
      }).observe(panel, { attributes: true, attributeFilter: ['class'] });
      document.getElementById(id)!.click();
    }), { id: back, k: kind });
    expect(closing.level, 'the dim is part way out at 100 ms of the close').toBeGreaterThan(0.05);
    expect(closing.level).toBeLessThan(0.99);
    expect(closing.onPlay, 'the play button behind the dim receives the pointer').toBe(true);
    expect(closing.entriesAfter).toBe(closing.entries);
    expect(closing.hashAfter).toBe(closing.hash);
    expect(closing.stillClosing, 'the one close is still the only close').toBe(true);
  });
}

test('with reduced motion the dim still fades in and out while the panel only cross-fades @desktop @mobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await boot(page);
  await holdFallback(page);   // the close is paused at 100 ms: no real timer may end it first
  const opening = await page.evaluate(async () => {
    await (window as unknown as CreditsWindow).__openCredits();
    return { panel: document.getElementById('cardwrap')!.getAnimations().map(a => (a as CSSAnimation).animationName), all: document.getAnimations().map(a => (a as CSSAnimation).animationName) };
  });
  expect(opening.panel).toEqual(['panel-fade']);
  expect(opening.all, 'the dim fades in with reduced motion').toContain('dim-in-op');
  await shown(page, 'm-credits');
  await finishAnimations(page);
  // Pause at a fixed time where the engine lists the pseudo-element animation (chromium); WebKit does not, so the scrim level is sampled frame by frame
  // over the 200 ms fade and some frame has to lie part way out.
  const closing = await page.evaluate(() => new Promise<{ panel: string[]; levels: number[] }>(resolve => {
    const panel = document.getElementById('cardwrap')!;
    new MutationObserver((_r, observer) => {
      if (!panel.classList.contains('is-closing')) return;
      observer.disconnect();
      requestAnimationFrame(() => {
        for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100; }
        const names = panel.getAnimations().map(a => (a as CSSAnimation).animationName);
        const levels: number[] = [];
        const sample = (): void => {
          levels.push(Number(getComputedStyle(document.getElementById('menu')!, '::before').opacity));
          if (levels.length < 12 && !levels.some(level => level > 0.05 && level < 0.99)) requestAnimationFrame(sample); else resolve({ panel: names, levels });
        };
        sample();
      });
    }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    document.getElementById('m-credits-back')!.click();
  }));
  expect(closing.panel, 'the panel only fades out').toEqual(['panel-fade-out']);
  expect(closing.levels.some(level => level > 0.05 && level < 0.99), `the dim is part way out with reduced motion (levels ${closing.levels.join(', ')})`).toBe(true);
});

test('a change that opens no card leaves a running close playing @desktop @mobile', async ({ page }) => {
  await boot(page);
  await openCredits(page);
  await shown(page, 'm-credits');
  await finishAnimations(page);
  await holdFallback(page);
  // In one task: close, pause the out animation, then open the play screen (a router change that shows no card).
  const result = await page.evaluate(() => new Promise<{ before: boolean; after: boolean; step: boolean }>(resolve => {
    const panel = document.getElementById('cardwrap')!;
    new MutationObserver((_r, observer) => {
      if (!panel.classList.contains('is-closing')) return;
      observer.disconnect();
      requestAnimationFrame(() => {
        for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100; }
        const before = panel.classList.contains('is-closing');
        document.getElementById('m-playbig')!.click();
        // The play button may go through the history: wait for the screen change, however many frames it takes.
        const check = (): void => {
          if (document.getElementById('m-sub')!.hidden) { requestAnimationFrame(check); return; }
          resolve({ before, after: panel.classList.contains('is-closing'), step: true });
        };
        check();
      });
    }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    document.getElementById('m-credits-back')!.click();
  }));
  expect(result.before, 'the close is running').toBe(true);
  expect(result.step, 'the play screen opened').toBe(true);
  expect(result.after, 'a change that shows no card does not end the close').toBe(true);
  await finishAnimations(page);
  await expect(page.locator('#cardwrap.is-closing')).toHaveCount(0, { timeout: BOOT_TIMEOUT_MS });
});

test('the fallback timer ends a close whose animation never ends @desktop @mobile', async ({ page }) => {
  await boot(page);
  await openCredits(page);
  await shown(page, 'm-credits');
  await finishAnimations(page);
  await holdFallback(page);
  await page.evaluate(() => {
    document.getElementById('m-credits-back')!.click();
    for (const a of document.getAnimations()) a.pause();   // the animation neither runs on nor ends
  });
  await expect(page.locator('#cardwrap.is-closing')).toHaveCount(1);
  expect(await fireFallback(page), 'the close armed its fallback').toBe(1);
  await expect(page.locator('#cardwrap.is-closing')).toHaveCount(0);
});

test('the close fallback outlasts the panel token @desktop @mobile', async ({ page }) => {
  await boot(page);
  const token = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--motion-panel').trim());
  expect(token).toMatch(/^[\d.]+m?s$/);   // the engine may serialise 200ms as .2s
  const ms = token.endsWith('ms') ? parseFloat(token) : parseFloat(token) * 1000;
  expect(PANEL_CLOSE_FALLBACK_MS, 'the fallback may not cut the animation short').toBeGreaterThan(ms);
});

test('a card that opens in the frame before a close does not lend the close the size of the card before @desktop @mobile', async ({ page }) => {
  await holdResizeObservers(page);
  await boot(page);
  const read = (id: string) => page.evaluate(i => { const panel = document.getElementById('cardwrap')!; return { w: panel.offsetWidth, h: panel.offsetHeight, id: i }; }, id);
  // Back goes through the history (`history.go`), so the close starts in a later task than the click; under load that can be after the next
  // expect. A wait for no `.is-closing` alone then passes before the close has begun, and the next open races the pending traversal (#1922).
  // Wait for the card to hide first: from then on the traversal has landed and the close is running or done.
  const close = async (back: string, card: string) => {
    await press(page, back);
    await expect(page.locator(`#${card}`)).toHaveJSProperty('hidden', true);
    await expect(page.locator('#cardwrap.is-closing')).toHaveCount(0, { timeout: BOOT_TIMEOUT_MS });
  };
  await openCredits(page);
  await settle(page, 'm-credits');
  const credits = await read('m-credits');
  await close('m-credits-back', 'm-credits');
  await press(page, 'm-replays1');
  await settle(page, 'm-replays');
  const replays = await read('m-replays');
  await close('m-replays-back', 'm-replays');
  await openCredits(page);
  await settle(page, 'm-credits');
  await close('m-credits-back', 'm-credits');
  expect(Math.hypot(credits.w - replays.w, credits.h - replays.h), 'the two cards differ in size: the empty replay list is far shorter than Credits in every viewport').toBeGreaterThan(5);
  // Replays closes before its size was measured: the resize observer has not seen it, and the kept size is still Credits'.
  await page.evaluate(() => { (window as unknown as { __roHeld: boolean }).__roHeld = true; });   // from here the observers have seen Credits and not Replays
  const closing = await page.evaluate(() => new Promise<{ w: number; h: number }>(resolve => {
    const panel = document.getElementById('cardwrap')!;
    new MutationObserver((_r, observer) => {
      if (!panel.classList.contains('is-closing')) return;
      observer.disconnect();
      requestAnimationFrame(() => resolve({ w: parseFloat(panel.style.width), h: parseFloat(panel.style.height) }));
    }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    document.getElementById('m-replays1')!.click();
    // Back goes through the history, so it can only follow once Replays has opened: a frame may fall in between, and its resize observers would
    // measure Replays. They are held (see holdResizeObservers), so the kept size is still Credits' whenever the close runs.
    const closeOnceOpen = (): void => { if (document.getElementById('m-replays')!.hidden) requestAnimationFrame(closeOnceOpen); else document.getElementById('m-replays-back')!.click(); };
    requestAnimationFrame(closeOnceOpen);
  }));
  await releaseResizeObservers(page);
  expect(Math.abs(closing.h - replays.h), `closing height ${closing.h}, Replays ${replays.h}, Credits ${credits.h}`).toBeLessThan(1.5);
  expect(Math.abs(closing.w - replays.w)).toBeLessThan(1.5);
});

test('the wardrobe closes without a panel close @desktop @mobile', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => { location.hash = '#/inventory'; });
  await settle(page, 'm-inventory');
  await page.evaluate(() => {
    const w = window as unknown as { __marks: number };
    w.__marks = 0;
    new MutationObserver(() => { w.__marks++; }).observe(document.getElementById('cardwrap')!, { attributes: true, attributeFilter: ['class'] });
  });
  await page.goBack();
  await expect(page.locator('#m-inventory')).toBeHidden();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect(await page.evaluate(() => (window as unknown as { __marks: number }).__marks), 'the panel class never changed').toBe(0);
  await expect(page.locator('#cardwrap')).not.toHaveClass(/is-closing/);
});

// The dim of a card that opens during a close starts from the level the closing dim reached; a link to another card must not restart it.
test('a link from card to card keeps the carried dim level @desktop @mobile', async ({ page }) => {
  await boot(page);
  await press(page, 'm-shop1');
  await shown(page, 'm-shop');
  await finishAnimations(page);
  await holdFallback(page);
  const result = await page.evaluate(async () => {
    const wait = (done: () => boolean) => new Promise<void>(resolve => { const check = (): void => { if (done()) resolve(); else requestAnimationFrame(check); }; check(); });
    const panel = document.getElementById('cardwrap')!, menu = document.getElementById('menu')!;
    const level = (): number => {   // home-backed screens dim by a scrim, the others by the menu background
      const scrim = getComputedStyle(menu, '::before');
      return scrim.content !== 'none' ? Number(scrim.opacity) : Number(getComputedStyle(menu).backgroundColor.match(/[\d.]+/g)![3] ?? 1) / 0.55;
    };
    const pauseAt100 = (): void => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100; } };
    document.getElementById('shop-back')!.click();
    await wait(() => panel.classList.contains('is-closing'));
    pauseAt100();
    location.hash = '#/profile';   // a card opens during the close
    await wait(() => !document.getElementById('m-profile')!.hidden);
    pauseAt100();
    const carried = { level: level(), prop: menu.style.getPropertyValue('--dim-level') };
    location.hash = '#/profile/stats';   // card to card
    await wait(() => !document.getElementById('m-stats')!.hidden);
    return { carried, after: { level: level(), prop: menu.style.getPropertyValue('--dim-level') } };
  });
  expect(result.carried.prop, 'the dim carries the level of the closing dim').not.toBe('');
  expect(result.carried.level, 'the carried dim is part way').toBeGreaterThan(0.05);
  expect(result.after.prop, 'the link keeps the carried level').toBe(result.carried.prop);
  expect(Math.abs(result.after.level - result.carried.level), 'the dim does not restart').toBeLessThan(0.02);
});

test('the closing class leaves the panel after the transition @desktop', async ({ page }) => {
  await boot(page);
  await openCredits(page);
  await shown(page, 'm-credits');
  await finishAnimations(page);
  await closeAndRead(page, 'm-credits-back');
  await expect(page.locator('#cardwrap.is-closing')).toHaveCount(0, { timeout: BOOT_TIMEOUT_MS });
  await expect(page.locator('#cardwrap')).not.toHaveAttribute('aria-hidden', 'true');
});
