import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { waitForBuildBoot } from './wait-for-state';

for (const touch of [false, true]) test(`clam and starfish native ${touch ? 'touch' : 'mouse'} reaction and Settings switch @${touch ? 'mobile' : 'desktop'}`, async ({ page }) => {
  await page.addInitScript(p => { (window as unknown as { __preset: object }).__preset = p; }, PRESETS.twoPlayersGimmicks);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, test.info().timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.evaluate(() => window.__tick(5));
  await page.click('#m-playbig'); await page.click('.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => {
    window.__tick(100);
    window.__wbDebug!.setGimmicks([{ type: 'clam', x: 470, y: 565, t: 100, dir: 1, done: false, opening: 0, pearl: false }]);
  });
  const p = await page.evaluate(() => { const v = window.__wbDebug!.sceneView(); return { x: v.ox + 470 * v.s, y: v.oy + 565 * v.s }; });
  const before = await page.evaluate(() => localStorage.getItem('bv.profiles'));
  if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => window.__wbDebug!.gimmicks()[0])).toMatchObject({ type: 'clam', opening: 1 });
  expect(await page.evaluate(() => localStorage.getItem('bv.profiles'))).toEqual(before);
  await page.evaluate(() => window.__tick(180));
  expect(await page.evaluate(() => window.__wbDebug!.gimmicks()[0])).toMatchObject({ type: 'clam', opening: 0 });
  await page.evaluate(() => window.__wbDebug!.setGimmicks([{ type: 'starfish', x: 470, y: 565, t: 100, dir: 1, done: false, angle: 0, turn: 0 }]));
  if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => window.__wbDebug!.gimmicks()[0])).toMatchObject({ type: 'starfish', turn: 1 });
  await page.evaluate(() => window.__tick(40));
  const turning = await page.evaluate(() => window.__wbDebug!.gimmicks()[0]);
  if (turning.type !== 'starfish') throw new Error('expected turning starfish');
  // The fixed-step accumulator can run an extra decor tick across these harness RAFs.
  expect(turning.turn).toBe(1 + turning.t - 100);
  if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => window.__wbDebug!.gimmicks()[0])).toEqual(turning);
  await page.evaluate(() => window.__tick(100));
  const settled = await page.evaluate(() => window.__wbDebug!.gimmicks()[0]);
  expect(settled).toMatchObject({ type: 'starfish', turn: 0 });
  if (settled.type !== 'starfish') throw new Error('expected starfish');
  expect(settled.angle).toBeCloseTo(Math.PI / 2);
  expect(await page.evaluate(() => localStorage.getItem('bv.profiles'))).toEqual(before);
  await page.click('#menubtn'); await page.click('#p-settings'); await page.click('#settings-tab-display');
  await page.locator('#c-fx button').first().click();
  await page.click('#m-settings-back');
  await page.click('#p-resume');
  await page.evaluate(() => window.__tick(1));
  expect(await page.evaluate(() => window.__wbDebug!.gimmicks())).toEqual([]);
  const settings = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).fx.gimmicks);
  expect(settings).toBe(false);
});
