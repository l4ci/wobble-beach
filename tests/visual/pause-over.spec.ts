import { seedPage } from './boot-page';
import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { QUEST_READY_NOTICE, SCENARIOS } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

/** Boot the build and run the `pause-over` scenario; `css` and `watch` (run in the page) are added before the match starts. */
async function openPauseOver(page: Page, timeout: number, css?: string, watch?: () => void): Promise<void> {
  await seedPage(page, { preset: PRESETS.twoPlayers, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, timeout);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await document.fonts.load('64px "Luckiest Guy"');
    window.__wbDebug!.pinDaytime('noon');
    window.__tick(5);
  });
  if (css) await page.addStyleTag({ content: css });
  if (watch) await page.evaluate(watch);
  await SCENARIOS.find(s => s.name === 'pause-over')!.run(page);
}

test('pause-over keeps a settled HUD frame when repainted @desktop', async ({ page }, info) => {
  await openPauseOver(page, info.timeout);
  await expect(page.locator('#p-main')).toBeVisible();
  const frames = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    const paint = () => { window.__wbDebug!.paintScene(); return canvas.toDataURL(); };
    return [paint(), paint(), paint()];
  });
  // Repaint without advancing the frozen clock: a captured pause frame must not keep shaking.
  const hashes = frames.map(frame => createHash('sha256').update(frame).digest('hex'));
  expect(new Set(hashes).size, 'paused HUD pixels must be independent of cosmetic RNG draws').toBe(1);
});

test('pause-over opens the pause only after its quest notice has slid in @desktop', async ({ page }, info) => {
  // The forced delay: a slide-in of 2 s instead of 0.2 s, so a scenario that does not wait for it always clicks too early. The pause moves
  // and scales the notice; in the middle of its slide Chromium may keep the rounding of the moving layer, and then the notice's lower
  // border is one pixel row off (352 pixels at 464,137, #2799).
  await openPauseOver(page, info.timeout, '#toast.show { transition-duration: 2s !important; }', () => {
    document.getElementById('menubtn')!.addEventListener('click', () => {
      const toast = document.getElementById('toast')!;
      document.body.dataset.noticeAtPause = `${toast.childElementCount} notice, ${toast.getAnimations().length} running`;
    }, true);
  });
  await expect(page.locator('#toast .toast-item .tt')).toHaveText([QUEST_READY_NOTICE]);
  await expect(page.locator('body')).toHaveAttribute('data-notice-at-pause', '1 notice, 0 running');
});

test('a notice over the pause leaves its title, players and buttons free (#3078) @desktop', async ({ page }, info) => {
  await openPauseOver(page, info.timeout);
  await expect(page.locator('#toast .toast-item')).toBeVisible();
  for (const [width, height] of [[1280, 800], [1920, 1080], [844, 390], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    // The page takes a new window size in a later frame.
    await expect.poll(() => page.evaluate(() => { window.__tick(1); return document.body.clientHeight; })).toBe(height);
    const covered = await page.evaluate(() => {
      const a = document.querySelector('#toast .toast-item')!.getBoundingClientRect();
      const parts = [...document.querySelectorAll('#m-pause .ptitle, #m-pause .board button, #m-pause .board-body > *, #menubtn')].filter(el => el.getClientRects().length);
      const hidden = parts.filter(el => { const b = el.getBoundingClientRect(); return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1; });
      return { parts: parts.length, inWindow: a.top >= 0 && a.bottom <= innerHeight, hidden: hidden.map(el => `${el.id || el.className} ${Math.round(a.top)}-${Math.round(a.bottom)}`) };
    });
    expect(covered.parts, `${width}x${height}`).toBeGreaterThan(4);
    expect({ ...covered, parts: 0 }, `${width}x${height}`).toEqual({ parts: 0, inWindow: true, hidden: [] });
  }
});
