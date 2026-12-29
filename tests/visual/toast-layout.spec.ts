import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { join } from 'node:path';
import { playwrightPorts } from '../support/playwright-ports';
import { PRESETS } from './presets';
import { finishAnimations, SCENARIOS } from './scenarios';
import { expectBooted } from './wait-for-state';

let server: ViteDevServer, modulePort: number;
test.beforeAll(async ({}, info) => {
  modulePort = playwrightPorts('visual', process.env, info.config.workers).workerPort(info.parallelIndex);
  server = await createServer({ cacheDir: join(import.meta.dirname, '__out__', `toast-vite-${process.env.ROTA_DB_SUFFIX ?? 'test'}-${info.parallelIndex}`),
    server: { host: '127.0.0.1', port: modulePort, strictPort: true, hmr: false, watch: null }, define: { __WB_DEBUG_HOOK__: 'true' } });
  await server.listen();
});
test.afterAll(async () => { await server?.close(); });
async function boot(page: Page, preset = PRESETS.twoPlayers) {
  await seedPage(page, { preset, clock: 'deterministic' });
  await page.goto(`http://127.0.0.1:${modulePort}/?wbdebug=1`);
  await expectBooted(page);
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
}
test('tournament bracket displays popups before the tournament ends @desktop @mobile', async ({ page }) => {
  await boot(page, PRESETS.tournament);
  await notify(page, 1);
  await SCENARIOS.find(s => s.name === 'tournament-overlay')!.run(page);
  await expect(page.locator('#tour')).toBeVisible();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await notify(page, 1);
  await expect(page.locator('#toast .toast-item')).toHaveCount(1);
  await expect(page.locator('#toast .tt')).toContainText('×2');
  await expect(page.locator('#toast')).toBeVisible();
  await page.evaluate(() => window.__tick(241));
  await expect(page.locator('#toast .toast-item')).toHaveCount(0);
});
async function notify(page: Page, count = 4, twoLines = false) {
  await page.evaluate(async ({ path, count, twoLines }) => {
    const { toast } = await import(/* @vite-ignore */ path);
    for (let n = 0; n < count; n++) toast({ gain: 'quest:matches', title: twoLines ? `Quest complete ${n} · Your profile changes have been saved.` : `Quest complete ${n}`, sub: twoLines ? '' : '+5 Gold' });
  }, { path: `http://127.0.0.1:${modulePort}/src/ui/components/toast.ts`, count, twoLines });
}
for (const [width, height] of [[390, 844], [844, 390], [320, 568]]) {
  for (const twoLines of [false, true]) test(`popup stack ${twoLines ? 'two-line' : 'title and subtitle'} clears Lobby controls at ${width}x${height} @desktop @mobile`, async ({ page }) => {
    await page.setViewportSize({ width, height }); await boot(page); await notify(page, 4, twoLines);
    const popups = page.locator('#toast .toast-item');
    await expect(popups).toHaveCount(3);
    await page.evaluate(() => window.__tick(1)); await finishAnimations(page);
    await expect(page.locator('#toast')).toHaveAttribute('aria-live', 'polite');
    await expect(page.locator('#toast')).toHaveAttribute('aria-atomic', 'false');
    const measures = await popups.evaluateAll(nodes => nodes.map(el => {
      const r = el.getBoundingClientRect();
      const overlaps = [...document.querySelectorAll('.home-top button, .home-nav button, #settings-button')].filter(button => {
        const b = button.getBoundingClientRect();
        return b.width && b.height && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
      }).map(el => el.id);
      return { width: r.width, height: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom, overlaps,
        titleLines: el.querySelector('.tt')!.getBoundingClientRect().height / parseFloat(getComputedStyle(el.querySelector('.tt')!).lineHeight),
        subLines: el.querySelector('.ts') ? el.querySelector('.ts')!.getBoundingClientRect().height / parseFloat(getComputedStyle(el.querySelector('.ts')!).lineHeight) : 0 };
    }));
    for (const r of measures) {
      expect(r.left).toBeGreaterThanOrEqual(0); expect(r.right).toBeLessThanOrEqual(width);
      expect(r.top).toBeGreaterThanOrEqual(0); expect(r.bottom).toBeLessThan(height);
      expect(r.overlaps).toEqual([]); expect(r.titleLines).toBeCloseTo(twoLines ? 2 : 1, 1); expect(r.subLines).toBeCloseTo(twoLines ? 0 : 1, 1);
    }
    await page.screenshot({ path: test.info().outputPath('popup-stack.png') });
    await popups.first().click(); await expect(popups.last()).toContainText('Quest complete 3');
    await page.evaluate(() => window.__tick(241)); await expect(popups).toHaveCount(0);
  });
}
// #3080: on an upright phone the icons are a column at the right edge, where a full-width stack would lie over them.
for (const [width, height] of [[390, 844], [320, 568]]) {
  for (const id of ['settings-button', 'm-news-icon', 'm-replays1', 'm-board1']) test(`#${id} takes a tap beside three messages at ${width}x${height} @mobile`, async ({ page }) => {
    await page.setViewportSize({ width, height }); await boot(page);
    if (id === 'm-board1') await page.evaluate(() => { document.getElementById('m-board1')!.hidden = false; });   // shown with the account service only
    await notify(page, 4, true);
    await expect(page.locator('#toast .toast-item')).toHaveCount(3);
    await finishAnimations(page);
    await page.evaluate(id => { document.getElementById(id)!.addEventListener('click', () => { document.body.dataset.tapped = id; }); }, id);
    const box = (await page.locator(`#${id}`).boundingBox())!;
    await page.touchscreen.tap(box.x + 2, box.y + box.height / 2);   // the edge next to the messages
    await expect(page.locator('body')).toHaveAttribute('data-tapped', id);
  });
}
test('court defers queued popups during a rally and restarts the lifetime after play @desktop @mobile', async ({ page }) => {
  await boot(page); await notify(page, 1);
  await expect(page.locator('#toast .toast-item')).toHaveCount(1);
  await SCENARIOS.find(s => s.name === 'canvas-countdown')!.run(page);
  const phase = await page.evaluate(() => {
    for (let n = 0; n < 300 && window.__wbDebug!.online.world().phase !== 'play'; n++) window.__tick(1);
    return window.__wbDebug!.online.world().phase;
  });
  expect(phase).toBe('play');
  await expect(page.locator('#toast')).toBeHidden();
  await notify(page, 1); await page.evaluate(() => window.__tick(600));
  await expect(page.locator('#toast')).toBeHidden();
  await page.locator('#menubtn').click(); await page.evaluate(() => window.__tick(1));
  await expect(page.locator('#toast .toast-item')).toHaveCount(1);
  await expect(page.locator('#toast .tt')).toContainText('×2');
  await expect(page.locator('#toast')).toBeVisible();
  await page.evaluate(() => window.__tick(230)); await expect(page.locator('#toast .toast-item')).toHaveCount(1);
  await page.evaluate(() => window.__tick(12)); await expect(page.locator('#toast .toast-item')).toHaveCount(0);
});

test('popup keyboard activation closes only the popup, without navigating the menu @desktop @mobile', async ({ page }) => {
  await boot(page);
  for (const key of ['Enter', 'Space']) {
    await notify(page, 1);
    const popup = page.locator('#toast .toast-item');
    await popup.focus(); await page.keyboard.press(key);
    await expect(popup).toHaveCount(0);
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', true);
  }
});

for (const [refusal, message] of [
  ['version-mismatch', 'Game version changed: reload for rewards'],
  ['career-locked', 'Match not verified: no reward'],
] as const) test(`refused ticket notice ${refusal} fits the game at 320px @desktop @mobile`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 }); await boot(page);
  await page.evaluate(async ({ path, refusal }) => {
    const { toastMatchStart } = await import(/* @vite-ignore */ path);
    toastMatchStart(refusal);
  }, { path: `http://127.0.0.1:${modulePort}/src/ui/components/match-start-notice.ts`, refusal });
  await expect(page.locator('#toast .tt')).toHaveText(message);
  await expect(page.locator('#toast')).not.toContainText('Offline');
  await page.evaluate(() => window.__tick(1)); await finishAnimations(page);
  const box = (await page.locator('#toast .toast-item').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
});
