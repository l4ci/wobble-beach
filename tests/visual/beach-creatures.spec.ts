import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { waitForBuildBoot } from './wait-for-state';
import { openPlay } from './menu-entry';

for (const touch of [false, true]) test(`clam and starfish native ${touch ? 'touch' : 'mouse'} reaction and Settings switch @${touch ? 'mobile' : 'desktop'}`, async ({ page }) => {
  await page.addInitScript(p => { (window as unknown as { __preset: object }).__preset = p; }, PRESETS.twoPlayersGimmicks);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, test.info().timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.evaluate(() => window.__tick(5));
  await openPlay(page); await page.click('.modebtn[data-mode="bot"]'); await page.click('#m-play');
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
  await page.locator('#c-gimmicks button[role=switch]').click();
  await page.click('#m-settings-back');
  await page.click('#p-resume');
  await page.evaluate(() => window.__tick(1));
  expect(await page.evaluate(() => window.__wbDebug!.gimmicks())).toEqual([]);
  const settings = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).fx.gimmicks);
  expect(settings).toBe(false);
});

// Native touch must reach small scenery targets at phone scale, beyond the mouse halo.
test('small creature touch halos stay in CSS pixels on a phone @mobile', async ({ page }, info) => {
  const preset = { ...PRESETS.twoPlayersGimmicks };
  const settings = JSON.parse(preset['bv.settings']!);
  settings.fx = { ...settings.fx, clouds: false, sun: false, particles: false };
  settings.devs = ['wasd', 'arrows'];
  preset['bv.settings'] = JSON.stringify(settings);
  await page.addInitScript(p => { (window as unknown as { __preset: object }).__preset = p; }, preset);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.evaluate(() => window.__tick(5));
  await openPlay(page); await page.click('.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => window.__tick(100));
  const metrics = [];
  for (const type of ['clam', 'starfish', 'hermitCrab', 'octopus'] as const) {
    const point = await page.evaluate(type => {
      const api = window.__wbDebug!, v = api.sceneView();
      const base = { x: 470, dir: 1, t: 120, done: false };
      const g = type === 'clam' ? { ...base, type, y: 565, opening: 0, pearl: false }
        : type === 'starfish' ? { ...base, type, y: 565, turn: 0, angle: 0 }
          : type === 'hermitCrab' ? { ...base, type, y: 565, v: .22, hiding: 0 }
          : { ...base, type, y: 460 };
      api.setGimmicks([g]);
      const radius = type === 'clam' ? 24 : type === 'starfish' ? 25 : type === 'hermitCrab' ? 22 : 9;
      return { x: v.ox + (g.x + radius) * v.s + 5, y: v.oy + (g.y - (type === 'clam' ? 6 : type === 'hermitCrab' ? 4 : 0)) * v.s + (type === 'octopus' ? 1 : 0),
        type, scale: v.s, bodyRadiusCss: radius * v.s, mouseRadiusCss: radius * v.s + 3, touchRadiusCss: radius * v.s + 6 };
    }, type);
    const viewport = page.viewportSize()!;
    expect(point.x).toBeGreaterThan(0); expect(point.x).toBeLessThan(viewport.width);
    expect(point.y).toBeGreaterThan(0); expect(point.y).toBeLessThan(viewport.height);
    const resting = await page.evaluate(() => window.__wbDebug!.gimmicks()[0]);
    await page.mouse.click(point.x, point.y);
    expect(await page.evaluate(() => window.__wbDebug!.gimmicks()[0]), 'mouse misses five CSS pixels beyond the body').toEqual(resting);
    await page.touchscreen.tap(point.x, point.y);
    expect(await page.evaluate(() => window.__wbDebug!.gimmicks()[0]), 'touch reaches the same exposed point')
      .toMatchObject(type === 'clam' ? { opening: 1 } : type === 'starfish' ? { turn: 1 } : type === 'hermitCrab' ? { hiding: 1 } : { sink: 0 });
    metrics.push(point);
  }
  await info.attach('phone-touch-targets', { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' });
});

for (const touch of [false, true]) test(`hermit crab hides from native ${touch ? 'padded touch' : 'mouse'} and resumes without progress @${touch ? 'mobile' : 'desktop'}`, async ({ page }) => {
  await page.addInitScript(p => { (window as unknown as { __preset: object }).__preset = p; }, PRESETS.twoPlayersGimmicks);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, test.info().timeout);
  await page.evaluate(() => window.__tick(5));
  await openPlay(page); await page.click('.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => {
    window.__tick(100);
    window.__wbDebug!.setGimmicks([{ type: 'hermitCrab', x: 470, y: 565, t: 100, dir: 1, done: false, v: .22, hiding: 0 }]);
  });
  const p = await page.evaluate(touch => {
    const v = window.__wbDebug!.sceneView();
    // Outside the 3 CSS px mouse margin, inside the 6 CSS px touch margin.
    return { x: v.ox + (470 + (touch ? 22 + 4.5 / v.s : 0)) * v.s, y: v.oy + 561 * v.s };
  }, touch);
  const progress = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => /^bv\.(stats\.|identities|profiles)/.test(key))));
  const before = await progress();
  if (touch) {
    await page.mouse.click(p.x, p.y);
    expect(await page.evaluate(() => window.__wbDebug!.gimmicks()[0])).toMatchObject({ hiding: 0, x: 470 });
  }
  if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => window.__wbDebug!.gimmicks()[0])).toMatchObject({ hiding: 1, x: 470 });
  await page.evaluate(() => window.__tick(40));
  const hidden = await page.evaluate(() => window.__wbDebug!.gimmicks()[0]);
  expect(hidden).toMatchObject({ x: 470 });
  if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => window.__wbDebug!.gimmicks()[0])).toEqual(hidden);
  await page.evaluate(() => window.__tick(100));
  const peek = await page.evaluate(() => window.__wbDebug!.gimmicks()[0]);
  expect(peek).toMatchObject({ x: 470 });
  await page.screenshot({ path: test.info().outputPath('hermit-peeking.png') });
  await page.evaluate(() => window.__tick(100));
  const resumed = await page.evaluate(() => window.__wbDebug!.gimmicks()[0]);
  expect(resumed).toMatchObject({ hiding: 0 }); expect(resumed.x).toBeGreaterThan(470);
  expect(await progress()).toEqual(before);
  await page.click('#menubtn'); await page.click('#p-settings'); await page.click('#settings-tab-display');
  await page.locator('#c-gimmicks button[role=switch]').click(); await page.click('#m-settings-back'); await page.click('#p-resume');
  await page.evaluate(() => window.__tick(1));
  expect(await page.evaluate(() => window.__wbDebug!.gimmicks())).toEqual([]);
});
