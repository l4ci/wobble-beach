import { openCase as navigateCase } from './open-case';
import { expect, test, type FrameLocator, type Page } from '@playwright/test';

// The one open and close transition for panels (#1116), read in the library frame (chromium only: Web Animations and computed styles).
// tests/visual/panel-transition.spec.ts covers the same panel inside the real game (tap while opening, a card opened during a close,
// scroll, canvas and empty-title cards) and runs in webkit as well, because the shop thumbnails and the history-driven Back differ there.
async function open(page: Page): Promise<FrameLocator> {
  return navigateCase(page, 'panel-transition', { query: '&verify=off&viewport=1280x800' });
}
const names = (frame: FrameLocator, sel: string) => frame.locator(sel).evaluate(el => ({
  names: el.getAnimations().map(a => (a as CSSAnimation).animationName),
  ms: el.getAnimations().map(a => a.effect?.getComputedTiming().duration),
}));

test('the panel opens with fade, lift and scale in 200 ms', async ({ page }) => {
  const frame = await open(page);
  // The frame loads settled; close and reopen to read the live opening.
  await frame.locator('.cv:not([hidden]) > .pclose').click();
  await frame.locator('#lib-panel-reopen').click();
  const opened = await names(frame, '#cardwrap');
  expect(opened.names.sort()).toEqual(['panel-fade', 'panel-lift']);
  expect(opened.ms).toEqual([200, 200]);
});

test('the real panel plays the close, takes no input and goes away', async ({ page }) => {
  const frame = await open(page);
  await frame.locator('.cv:not([hidden]) > .pclose').click();
  const panel = frame.locator('#cardwrap.is-closing');
  await expect(panel).toHaveCount(1);
  expect(await panel.evaluate(el => getComputedStyle(el).pointerEvents)).toBe('none');
  expect(await panel.getAttribute('aria-hidden')).toBe('true');
  expect((await names(frame, '#cardwrap')).names.sort()).toEqual(['panel-drop', 'panel-fade-out']);
  // Input is never blocked: the control behind the panel answers at once, and the new card clears the close.
  await frame.locator('#lib-panel-reopen').click();
  await expect(frame.locator('.cv:not([hidden])')).toHaveCount(1);
  await expect(frame.locator('#cardwrap.is-closing')).toHaveCount(0);
});

test('with reduced motion the panel only fades', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const frame = await open(page);
  await frame.locator('.cv:not([hidden]) > .pclose').click();
  expect(await names(frame, '#cardwrap')).toEqual({ names: ['panel-fade-out'], ms: [200] });
  await frame.locator('#lib-panel-reopen').click();
  expect((await names(frame, '#cardwrap')).names).toEqual(['panel-fade']);
  // The dim keeps fading with reduced motion.
  expect(await frame.locator('body').evaluate(() => document.getAnimations().map(a => (a as CSSAnimation).animationName))).toContain('dim-in');
});

test('the transition case reports every declared state as pass with verification on', async ({ page }) => {
  await navigateCase(page, 'panel-transition', { query: '&viewport=1280x800' });
  for (const state of ['open', 'opening', 'closing', 'dim-in', 'dim-out', 'reduced-motion']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`), state).toHaveAttribute('data-status', 'pass');
  }
  await expect(page.locator('#diagnostics')).toHaveText('');
});

test('the closing and opening states fail when the transition is missing', async ({ page }) => {
  test.setTimeout(60_000);
  // Without the router hook nothing closes with an animation; without the panel animation nothing opens with one.
  await page.route('**/src/ui/panel-close.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('export function withPanelClose(change) {', 'export function withPanelClose(change) { change(); return;') });
  });
  await navigateCase(page, 'panel-transition', { query: '&viewport=1280x800' });
  // A missing transition makes each act wait out its 5 s signal timeout, so the frame renders late.
  await expect(page.locator('#preview-state')).toHaveText('Rendered', { timeout: 25_000 });
  await expect(page.locator('#expectations li[data-state="closing"]')).toHaveAttribute('data-status', 'fail');
  await expect(page.locator('#expectations li[data-state="open"]')).toHaveAttribute('data-status', 'pass');
});

test('the opening state fails when the panel does not animate', async ({ page }) => {
  test.setTimeout(60_000);
  await page.route(/\.css(\?|$)/, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/\.cardwrap,\.board\s*\{\s*animation:\s*panel-fade[^}]*\}/, '.cardwrap,.board{}') });   // one rule for both board hosts (#1204)
  });
  await navigateCase(page, 'panel-transition', { query: '&viewport=1280x800' });
  // A missing transition makes each act wait out its 5 s signal timeout, so the frame renders late.
  await expect(page.locator('#preview-state')).toHaveText('Rendered', { timeout: 25_000 });
  await expect(page.locator('#expectations li[data-state="opening"]')).toHaveAttribute('data-status', 'fail');
});

// #2019: exits settle without the opening curve's overshoot.
test('closing uses a shorter ease-out drop while opening keeps its lift', async ({ page }) => {
  const frame = await open(page);
  const close = await frame.locator('#cardwrap').evaluate(panel => {
    panel.querySelector<HTMLElement>('.cv:not([hidden]) > .pclose')!.click();
    const animations = panel.getAnimations();
    for (const animation of animations) animation.pause();
    const drop = animations.find(a => (a as CSSAnimation).animationName === 'panel-drop')!;
    return { duration: drop.effect!.getTiming().duration, easing: (drop.effect as KeyframeEffect).getKeyframes()[0]!.easing,
      end: (drop.effect as KeyframeEffect).getKeyframes().at(-1) };
  });
  expect(close.duration).toBe(150);
  expect(close.easing).toBe('ease-out');
  expect(close.end!.translate).toMatch(/^0(?:px)? 6px$/);
  expect(Number(close.end!.scale)).toBe(.98);
});
