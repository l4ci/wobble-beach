import { join } from 'node:path';
import { createServer } from 'vite';
import { expect, test } from '@playwright/test';
import { playwrightPorts } from '../support/playwright-ports';
import { checkPopups, measure, problems } from './control-size-lib';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

/**
 * #1114 popup and touch-size checks. The per-scenario control walk (every visible control 32px high, `--ctl-gap`
 * apart, uncut, also at 320px) lives in control-size-lib.ts and runs inside compare.spec.ts, on the same page
 * load as the pixel compare, on chromium desktop and mobile only.
 */

test('dismissible notices retain button targets, readable copy and stack gaps @desktop @mobile', async ({ page }, info) => {
  const port = playwrightPorts('visual', process.env, info.config.workers).workerPort(info.parallelIndex);
  const server = await createServer({ cacheDir: join(import.meta.dirname, '__out__', `control-popup-vite-${process.env.ROTA_DB_SUFFIX ?? 'test'}-${info.parallelIndex}`),
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false }, define: { __WB_DEBUG_HOOK__: 'true' } });
  try {
    await server.listen();
    await page.addInitScript(preset => { Object.assign(window, { __preset: preset }); }, PRESETS.player);
    await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
    await page.goto(`http://127.0.0.1:${port}/?wbdebug=1`);
    await waitForBuildBoot(page, info.timeout);
    // The harness freezes the 250ms boot fade timer too: advance it before waiting for removal.
    await page.evaluate(() => window.__tick(20));
    await page.locator('#boot-loading').waitFor({ state: 'detached' });
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await page.evaluate(() => document.fonts.ready);
    for (const singleField of [false, true]) {
      await page.evaluate(async ({ path, singleField }) => {
        const { toast } = await import(/* @vite-ignore */ path);
        for (const el of document.querySelectorAll<HTMLButtonElement>('#toast .toast-item')) el.click();
        for (let n = 0; n < 3; n++) toast(singleField
          ? `Quest complete ${n} · Your profile changes have been saved.`
          : { ic: 'achievement:medal', title: `Achievement ${n}`, sub: 'Volker · First win' });
      }, { path: `http://127.0.0.1:${port}/src/ui/components/toast.ts`, singleField });
      await finishAnimations(page);
      const { boxes } = await measure(page);
      const popups = boxes.filter(b => b.popup);
      expect(popups).toHaveLength(3);
      checkPopups(popups);
      // This foreground stack can cover the Home side rail. Check its own layout here;
      // the scenario walk above retains the full control set, and toast-layout checks the protected bars.
      expect(problems(popups).overlaps, 'popup buttons do not overlap one another').toEqual([]);
      expect(problems(popups).tight, 'popup buttons retain the row-gap rule').toEqual([]);
      const hit = await page.locator('#toast').evaluate(root => {
        const items = [...root.querySelectorAll('.toast-item')], a = items[0]!.getBoundingClientRect(), b = items[1]!.getBoundingClientRect();
        return { root: getComputedStyle(root).pointerEvents, item: getComputedStyle(items[0]!).pointerEvents,
          gapHitsPopup: !!document.elementFromPoint(a.x + a.width / 2, (a.bottom + b.top) / 2)?.closest('#toast') };
      });
      expect(hit).toEqual({ root: 'none', item: 'auto', gapHitsPopup: false });
    }
  } finally { await server.close(); }
});

test('the match stick and jump keep the touch.css sizes @mobile', async ({ page }) => {
  await page.goto('/dist/index.html?wbdebug=1');
  const sizes = await page.evaluate(() => {
    const make = (cls: string) => { const el = document.createElement('div'); el.className = cls; document.body.append(el); return el; };
    const stick = make('stickbox idle'), jump = make('jumpbtn idle');
    const root = getComputedStyle(document.documentElement);
    const token = (name: string) => parseFloat(root.getPropertyValue(name));
    return {
      stick: [stick.clientWidth, stick.clientHeight], jump: [jump.clientWidth, jump.clientHeight],
      expectStick: [token('--stick-w'), token('--stick-h')], expectJump: [token('--jump-size'), token('--jump-size')],
    };
  });
  expect(sizes.expectStick.every(Number.isFinite) && sizes.expectJump.every(Number.isFinite), 'touch.css tokens resolve').toBe(true);
  expect(sizes.stick).toEqual(sizes.expectStick);
  expect(sizes.jump).toEqual(sizes.expectJump);
});
