import type {} from '../../tools/ui-library/perf-fixture';
import type { PerfView } from '../../src/ui/screens/perf-overlay';
import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

const OVERLAY = ['good-same-network', 'direct', 'medium-internet', 'poor-relay', 'unknown', 'measuring', 'waiting', 'frames-only', 'low-frame-rate'];
const HISTORY = ['good', 'dropout', 'low-frame-rate', 'stood-still', 'closed', 'none'];
const LANGS = ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da'] as const;
const SIZES = [[320, 568], [568, 320], [390, 844], [844, 390], [1280, 800]] as const;
/** The widest values a bad match shows. */
const WIDE: PerfView = { fps: 120, frameMs: 128.4, link: { active: true, rttMs: 1320, jitterMs: 1170, waiting: false, waitMs: 118_300, waitPhases: 1 }, path: { kind: 'relay', transport: 'tcp' } };

interface Box { x: number; y: number; width: number; height: number }
const apart = (a: Box, b: Box): boolean => a.x + a.width <= b.x || a.x >= b.x + b.width || a.y + a.height <= b.y || a.y >= b.y + b.height;
const box = async (page: Page, selector: string): Promise<Box> => (await page.locator(selector).boundingBox())!;

test('performance overlay: every declared state is executable', async ({ page }) => {
  for (const state of OVERLAY) await openVerifiedFrame(page, 'perf-overlay', state);
});
test('last online match: every declared state is executable', async ({ page }) => {
  for (const state of HISTORY) await openVerifiedFrame(page, 'perf-history', state);
});

/** One line, centred at the top, with the score right under it and every control and the notice free. */
async function expectLine(page: Page, width: number, top: number, label: string): Promise<Box> {
  const own = await box(page, '#perf-overlay'), score = await page.evaluate(() => window.__perfScore!());
  expect(own.height, `${label}: one line`).toBeLessThanOrEqual(18);
  expect(own.y, label).toBeCloseTo(top, 0);
  expect(Math.abs(own.x + own.width / 2 - width / 2), `${label}: centred`).toBeLessThanOrEqual(1);
  expect(own.x, label).toBeGreaterThanOrEqual(0);
  expect(score.top, `${label}: above the score`).toBeGreaterThanOrEqual(own.y + own.height);
  for (const part of ['.po-fps > span:first-child', '.po-link svg', '.po-delay']) await expect(page.locator(`#perf-overlay ${part}`), `${label}: ${part}`).toBeVisible();
  for (const id of ['#menubtn', '#settings-button', '#offline-indicator', '#link-wait']) if (await page.locator(id).isVisible()) expect(apart(own, await box(page, id)), `${label}: clear of ${id}`).toBe(true);
  return own;
}
const stall = (page: Page, offline = false) => page.evaluate(([view, off]) => {
  window.__perfView!(view, off);
  window.__perfView!({ ...view, link: { ...view.link, waiting: true, waitPhases: 2 } }, off);
  window.__perfView!({ ...view, link: { ...view.link, waiting: true, waitPhases: 2, waitMs: view.link.waitMs + 900 } }, off);
}, [WIDE, offline] as const);

for (const [width, height] of SIZES) test(`performance overlay: one line above the score, clear of the controls, in every language at ${width}x${height}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'perf-overlay', 'good-same-network');
  for (const lang of LANGS) {
    await page.evaluate(l => window.__perfLanguage!(l), lang);
    for (const offline of [false, true]) {
      await stall(page, offline);
      await expect(page.locator('#link-wait')).toBeVisible();
      await expectLine(page, width, 4, `${lang}${offline ? ', offline' : ''}`);
    }
    await expect(page.locator('#link-mark')).toBeHidden();
  }
  await page.screenshot({ path: info.outputPath(`perf-overlay-${width}.png`) });
});

test('performance overlay: leaves out the least important values where the line is too long, and takes them back with more space', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openVerifiedFrame(page, 'perf-overlay', 'good-same-network');
  await page.evaluate(view => window.__perfView!(view), WIDE);
  for (const part of ['.po-wait', '.po-transport', '.po-jitter', '.po-frame', '.po-step', '.po-path']) await expect(page.locator(`#perf-overlay ${part}`)).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  // The toolbar reports its new place after the resize; the app draws again half a second later.
  await expect(async () => {
    await page.evaluate(view => window.__perfView!(view), WIDE);
    await expect(page.locator('#perf-overlay .po-wait')).toBeVisible({ timeout: 100 });
  }).toPass();
  await expect(page.locator('#perf-overlay')).toHaveText(/^120 FPS · 128\.4 ms.* · 1320 ms ± 1170 ms.* · TCP.*118/);
  for (const part of ['.po-wait', '.po-transport', '.po-jitter', '.po-frame', '.po-step', '.po-path']) await expect(page.locator(`#perf-overlay ${part}`)).toBeVisible();
});

test('performance overlay: the score moves only while the line is there', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openVerifiedFrame(page, 'perf-overlay', 'good-same-network');
  const top = () => page.evaluate(() => window.__perfScore!().top), on = await top();
  await page.evaluate(() => window.__perfView!(null));
  expect(on - await top()).toBeGreaterThan(0);
  expect(on - await top()).toBeLessThanOrEqual(24);
});

test('performance overlay: the round mark comes back without the connection part', async ({ page }) => {
  await openVerifiedFrame(page, 'perf-overlay', 'good-same-network');
  await expect(page.locator('#link-mark')).toBeHidden();
  await page.evaluate(() => window.__perfView!(null));
  await expect(page.locator('#perf-overlay')).toBeHidden();
});

for (const [width, height] of SIZES) test(`last online match: fits ${width}x${height} in every language`, async ({ page }, info) => {
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'perf-history', 'closed');
  for (const lang of LANGS) {
    await page.evaluate(l => window.__perfLanguage!(l), lang);
    const opener = page.locator('.perf-last-open');
    await opener.click();
    const pop = page.locator('#perf-last .board');
    await expect(pop).toBeVisible();
    await page.evaluate(() => Promise.all(document.querySelector('#perf-last')!.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {}))));
    const own = await box(page, '#perf-last .board');
    expect(own.x, lang).toBeGreaterThanOrEqual(0); expect(own.y, lang).toBeGreaterThanOrEqual(0);
    expect(own.x + own.width, lang).toBeLessThanOrEqual(width); expect(own.y + own.height, lang).toBeLessThanOrEqual(height);
    const cut = await page.evaluate(() => [...document.querySelectorAll('#perf-last :is(h1,.board-body)')].filter(n => n.scrollWidth > n.clientWidth).map(n => n.textContent!.slice(0, 40)));
    expect(cut, lang).toEqual([]);
    if (lang === 'de') await page.screenshot({ path: info.outputPath(`perf-history-${width}.png`) });
    await page.keyboard.press('Escape');
    await expect(page.locator('#perf-last')).toHaveCount(0);
    await expect(opener).toBeFocused();
  }
});

test('performance overlay: the button for the tilt permission stands under the line, and at its own place without it', async ({ page }) => {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'perf-overlay', 'good-same-network');
    await page.evaluate(() => window.__perfTilt!(true));
    // With the gear the button stands under the toolbar; a real match has no gear.
    for (const [gear, place] of [[true, 68], [false, 10]] as const) {
      const label = `${width}x${height}, ${gear ? 'with' : 'without'} the gear`;
      await page.evaluate(view => window.__perfView!(view), WIDE);
      await page.evaluate(shown => { document.querySelector<HTMLElement>('#settings-button')!.hidden = !shown; }, gear);
      const own = await box(page, '#perf-overlay'), button = await box(page, '#tiltperm');
      expect(button.y, label).toBeGreaterThanOrEqual(own.y + own.height);
      expect(apart(button, await box(page, '#menubtn')), label).toBe(true);
      await page.evaluate(() => { document.querySelector<HTMLElement>('#perf-overlay')!.hidden = true; });
      expect((await box(page, '#tiltperm')).y, `${label}, off`).toBe(place);
      await page.evaluate(() => { document.querySelector<HTMLElement>('#perf-overlay')!.hidden = false; });
    }
  }
});

/** The touch controls at their fixed places, with the styles of the match; the round stick is the one of "jump with the stick". */
const touchControls = (page: Page, names: readonly string[]) => page.evaluate(names => names.map(name => {
  const el = document.createElement('div');
  el.className = name; el.style.display = 'block'; document.body.append(el);
  const { x, y, width, height } = el.getBoundingClientRect();
  el.remove();
  return { x, y, width, height };
}), names);

test('performance overlay: the waiting notice stays clear of the touch controls on the smallest phone', async ({ page }) => {
  for (const [width, height] of [[320, 568], [568, 320]] as const) {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'perf-overlay', 'good-same-network');
    // On its side, the round stick reaches the notice with and without the line.
    const controls = await touchControls(page, ['stickbox fixed', 'jumpbtn fixed', ...(height > width ? ['stickbox fixed tj-stick'] : [])]);
    for (const lang of LANGS) {
      await page.evaluate(l => window.__perfLanguage!(l), lang);
      await stall(page);
      const notice = await box(page, '#link-wait');
      for (const control of controls) expect(control.width).toBeGreaterThan(80);
      for (const control of controls) expect(apart(notice, control), `${lang} at ${width}x${height}`).toBe(true);
    }
  }
});

for (const [width, height, insets] of [[320, 568, { top: 47, bottom: 34 }], [390, 844, { top: 47, bottom: 34 }], [568, 320, { left: 47, right: 47, bottom: 21 }], [844, 390, { left: 47, right: 47, bottom: 21 }]] as const) {
  test(`performance overlay: one line clear of the notch, score and notice in every language at ${width}x${height}`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'the insets come from Chromium DevTools');
    await page.setViewportSize({ width, height });
    await (await page.context().newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets });
    await openVerifiedFrame(page, 'perf-overlay', 'good-same-network');
    for (const lang of LANGS) {
      await page.evaluate(l => window.__perfLanguage!(l), lang);
      await stall(page);
      const own = await expectLine(page, width, 'top' in insets ? insets.top : 4, lang);
      if ('left' in insets) expect(own.x, lang).toBeGreaterThanOrEqual(insets.left);
    }
  });
}
