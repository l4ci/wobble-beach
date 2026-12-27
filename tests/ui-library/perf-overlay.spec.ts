import type {} from '../../tools/ui-library/perf-fixture';
import type { PerfView } from '../../src/ui/screens/perf-overlay';
import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

const OVERLAY = ['good-same-network', 'medium-internet', 'poor-relay', 'unknown', 'measuring', 'waiting', 'frames-only', 'low-frame-rate'];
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

for (const [width, height] of SIZES) test(`performance overlay: clear of score and controls in every language at ${width}x${height}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'perf-overlay', 'good-same-network');
  for (const lang of LANGS) {
    await page.evaluate(l => window.__perfLanguage!(l), lang);
    for (const offline of [false, true]) {
      await page.evaluate(([view, off]) => {
        window.__perfView!(view, off);
        window.__perfView!({ ...view, link: { ...view.link, waiting: true, waitPhases: 2 } }, off);
        window.__perfView!({ ...view, link: { ...view.link, waiting: true, waitPhases: 2, waitMs: view.link.waitMs + 900 } }, off);
      }, [WIDE, offline] as const);
      const own = await box(page, '#perf-overlay'), score = await page.evaluate(() => window.__perfScore!());
      expect(own.x, lang).toBeGreaterThanOrEqual(0);
      expect(own.x + own.width, lang).toBeLessThanOrEqual(width / 2 + 40);
      expect(own.y + own.height, `${lang}: clear of the touch controls`).toBeLessThanOrEqual(height < 400 ? height * 0.62 : height * 0.5);
      expect(apart(own, { x: score.left, y: score.top, width: score.right - score.left, height: score.bottom - score.top }), `${lang}: clear of the score`).toBe(true);
      await expect(page.locator('#link-wait')).toBeVisible();
      expect(apart(own, await box(page, '#link-wait')), `${lang}: clear of the notice`).toBe(true);
      for (const id of ['#menubtn', '#settings-button', '#offline-indicator']) if (await page.locator(id).isVisible()) expect(apart(own, await box(page, id)), `${lang}: clear of ${id}`).toBe(true);
    }
    await expect(page.locator('#link-mark')).toBeHidden();
  }
  await page.screenshot({ path: info.outputPath(`perf-overlay-${width}.png`) });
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
