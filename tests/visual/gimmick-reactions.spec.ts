import { clickTile } from '../support/play-panel';
import { bootPage } from './boot-page';
import { expect, test, type Page, type TestInfo } from '../support/test';
import type { Gimmick } from '../../src/fx/gimmicks';
import { PRESETS } from './presets';
import { collectErrors } from '../support/page-errors';
import { openPlay } from './menu-entry';

test.use({ locale: 'de-DE' });
const tick = (page: Page, n = 1) => page.evaluate(n => window.__tick(n), n);
const fixture = async (page: Page, gimmicks: Gimmick[]) => {
  await page.evaluate(g => window.__wbDebug!.setGimmicks(g), gimmicks);
};
const state = (page: Page) => page.evaluate(() => window.__wbDebug!.gimmicks());
const project = (page: Page, point: { x: number; y: number }) => page.evaluate(p => {
  const v = window.__wbDebug!.sceneView();
  return { x: v.ox + p.x * v.s, y: v.oy + p.y * v.s };
}, point);
const progress = (page: Page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => /^bv\.(stats\.|identities|profiles)/.test(key))));
async function activate(page: Page, point: { x: number; y: number }, touch: boolean) {
  const beforeProgress = await progress(page);
  const p = await project(page, point);
  expect(p.x).toBeGreaterThan(0); expect(p.y).toBeGreaterThan(0);
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  expect(await progress(page), 'direct decorative activation does not award stats, gold or profile progress').toEqual(beforeProgress);
}
async function attachment(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
}
// Measure actual composited canvas pixels, including sea and foreground layers.
async function whiteShipPixels(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector('canvas')!, ctx = c.getContext('2d')!;
    const api = window.__wbDebug!, v = api.sceneView(), ship = api.gimmicks();
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    // The waves also have white crests. Compare with the same frame without the ship.
    api.setGimmicks([]);
    const sea = ctx.getImageData(0, 0, c.width, c.height).data;
    api.setGimmicks(ship);
    const white = (pixels: Uint8ClampedArray, i: number) =>
      pixels[i] > 220 && pixels[i + 1] > 220 && pixels[i + 2] > 220 && Math.abs(pixels[i] - pixels[i + 2]) < 10;
    let count = 0;
    for (let y = 390; y < 440; y += 0.5) for (let x = 470; x < 730; x += 0.5) {
      const i = (Math.floor((v.oy + y * v.s) * v.dpr) * c.width + Math.floor((v.ox + x * v.s) * v.dpr)) * 4;
      if (white(data, i) && !white(sea, i)) count++;
    }
    return count;
  });
}
const octopusPixels = (page: Page) => page.evaluate(() => {
  const c = document.querySelector('canvas')!, ctx = c.getContext('2d')!, v = window.__wbDebug!.sceneView();
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  let count = 0;
  for (let y = 410; y < 460; y += .5) for (let x = 480; x < 560; x += .5) {
    const i = (Math.floor((v.oy + y * v.s) * v.dpr) * c.width + Math.floor((v.ox + x * v.s) * v.dpr)) * 4;
    if (data[i] > data[i + 1] + 20 && data[i + 2] > data[i + 1] + 20 && data[i + 2] > data[i]) count++;
  }
  return count;
});
// Subtract a no-castle painting of the same frozen frame. This also captures outlines
// at phone scale, where antialiasing can leave no pixel in the exact fill color.
const castlePaint = (page: Page) => page.evaluate(() => {
  const api = window.__wbDebug!, gimmicks = api.gimmicks();
  const c = document.querySelector('canvas')!, ctx = c.getContext('2d')!;
  const pixels = ctx.getImageData(0, 0, c.width, c.height).data, v = api.sceneView();
  api.setGimmicks([]);
  const empty = ctx.getImageData(0, 0, c.width, c.height).data;
  api.setGimmicks(gimmicks);
  let count = 0, top = Infinity;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const wx = (x / v.dpr - v.ox) / v.s, wy = (y / v.dpr - v.oy) / v.s;
    if (wx < 560 || wx > 640 || wy < 530 || wy >= 574) continue;
    const i = (y * c.width + x) * 4;
    if (Math.max(Math.abs(pixels[i] - empty[i]), Math.abs(pixels[i + 1] - empty[i + 1]), Math.abs(pixels[i + 2] - empty[i + 2])) > 8) {
      count++; top = Math.min(top, wy);
    }
  }
  return { count, top };
});
// Exact interior palette avoids counting sky, sea, players or antialiased string pixels.
const kitePaintY = (page: Page) => page.evaluate(() => {
  window.__wbDebug!.paintScene();
  const c = document.querySelector('canvas')!, pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  const v = window.__wbDebug!.sceneView();
  let count = 0, sum = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const wx = (x / v.dpr - v.ox) / v.s, wy = (y / v.dpr - v.oy) / v.s;
    if (wx < 520 || wx > 760 || wy < -100 || wy > 160) continue;
    const i = (y * c.width + x) * 4;
    // The kite is painted behind the scene's haze, so its two colours are matched by hue, not exactly.
    const r = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!;
    if ((r > 200 && g < 150 && b < 150) || (r > 215 && g > 170 && g < 235 && b < 110)) {
      count++; sum += wy;
    }
  }
  return { count, y: sum / count };
});
// Paint and read the same canvas frame atomically, including after native resize.
const cutPatch = (page: Page, point: { x: number; y: number }) => page.evaluate(p => {
  const api = window.__wbDebug!;
  api.paintScene();
  const v = api.sceneView(), c = document.querySelector('canvas')!;
  const x = Math.round((v.ox + p.x * v.s) * v.dpr), y = Math.round((v.oy + p.y * v.s) * v.dpr);
  return Array.from(c.getContext('2d')!.getImageData(x - 12, y - 12, 24, 24).data);
}, point);
function changedPixels(before: number[], after: number[]) {
  let count = 0;
  for (let i = 0; i < before.length; i += 4) {
    if (Math.max(Math.abs(before[i] - after[i]), Math.abs(before[i + 1] - after[i + 1]), Math.abs(before[i + 2] - after[i + 2])) > 8) count++;
  }
  return count;
}
// Independent expected painted quadratic, sampled from the frozen gimmick frame.
function stringPoint(g: Extract<Gimmick, { type: 'kite' }>, u: number) {
  const x = g.x + Math.sin(g.t * 0.03) * 22, y = g.y + Math.sin(g.t * 0.05) * 8;
  const q = 1 - u;
  return { x: q * q * x + 2 * q * u * (x - 90 * g.dir) + u * u * (g.x - 190 * g.dir),
    y: q * q * (y + 10) + 2 * q * u * (y + 190) + u * u * 438 };
}

for (const touch of [false, true]) test(`native ${touch ? 'touch' : 'mouse'} reactions use the painted scene @${touch ? 'mobile' : 'desktop'}`, async ({ page }, info) => {
  const errors = collectErrors(page);
  const preset = { ...PRESETS.twoPlayersGimmicks };
  const settings = JSON.parse(preset['bv.settings']!);
  settings.fx = { ...settings.fx, clouds: false, sun: false, particles: false };
  settings.devs = touch ? ['touch', 'touch'] : ['wasd', 'arrows'];
  preset['bv.settings'] = JSON.stringify(settings);
  if (touch) await page.addInitScript(() => {
    // As in input-flows: keep native touch while making local multiplayer available.
    const nativeMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const result = nativeMatchMedia(query);
      if (query === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true });
      return result;
    };
  });
  await bootPage(page, { preset, clock: 'deterministic' });
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await tick(page, 5);
  await openPlay(page); await clickTile(page, '.modebtn[data-mode="2p"]'); await page.click('#m-play');
  await tick(page, 220);
  const base = { dir: 1, t: 0, done: false };

  await fixture(page, [{ ...base, type: 'crab', variant: 'blue', x: 600, y: 570, v: 1.5 }]);
  await activate(page, { x: 600, y: 570 }, touch);
  expect((await state(page))[0]).toMatchObject({ type: 'crab', variant: 'blue', scare: 90 });
  await tick(page, 10);
  expect((await state(page))[0]).toHaveProperty('variant', 'blue');

  await fixture(page, [{ ...base, type: 'octopus', x: 520, y: 460, t: 120 }]);
  const arm = await octopusPixels(page);
  expect(arm, 'the arm is painted above the sea').toBeGreaterThan(5);
  await attachment(page, info, 'octopus-waving');
  await activate(page, { x: 520, y: 440 }, touch);
  expect((await state(page))[0]).toMatchObject({ type: 'octopus', sink: 0 });
  await tick(page, 12);
  expect((await state(page))[0]).toHaveProperty('sink', 12);
  expect(await octopusPixels(page), 'the painted arm retreats below the water').toBeLessThan(arm * .8);
  await attachment(page, info, 'octopus-tapped');
  await tick(page, 12); expect(await state(page)).toEqual([]);

  await fixture(page, [{ ...base, type: 'cruise', x: 600, y: 446, v: 0 }]);
  const intact = await whiteShipPixels(page);
  expect(intact, 'ship decks are visible above the composited waterline').toBeGreaterThan(1000);
  await activate(page, { x: 650, y: 425 }, touch);
  const sinking = await state(page);
  expect(sinking).toHaveLength(1);
  expect(sinking[0]).toMatchObject({ type: 'cruise', sinking: { elapsed: 0 } });
  await tick(page, 25);
  await attachment(page, info, 'ship-separated-on-sea');
  const elapsed = (await state(page))[0];
  for (let n = 0; n < 4; n++) await activate(page, { x: 650, y: 425 }, touch);
  expect(await state(page)).toEqual([elapsed]);
  await tick(page, 100);
  expect(await whiteShipPixels(page), 'deck fragments sink below the sea surface').toBeLessThan(intact * 0.2);
  await attachment(page, info, 'ship-sunk-on-sea');
  await tick(page, 30); expect(await state(page)).toEqual([]);

  await fixture(page, [{ ...base, type: 'castle', x: 600, y: 575, fall: 0 }]);
  const standing = await castlePaint(page);
  expect(standing.count).toBeGreaterThan(20);
  await activate(page, { x: 600, y: 555 }, touch);
  expect((await state(page))[0]).toMatchObject({ type: 'castle', fall: 1 });
  await tick(page, 25);
  const collapsing = await state(page);
  for (let n = 0; n < 3; n++) await activate(page, { x: 600, y: 570 }, touch);
  expect(await state(page)).toEqual(collapsing);
  const flat = await castlePaint(page);
  expect(flat.count).toBeGreaterThan(5);
  expect(flat.count, 'painted castle area shrinks').toBeLessThan(standing.count * 0.5);
  expect(flat.top, 'painted towers flatten toward the ground').toBeGreaterThan(standing.top + 15);
  await attachment(page, info, 'castle-collapsing');
  await tick(page, 20); expect(await state(page)).toEqual([]);

  const cuts: { x: number; y: number }[] = [];
  for (const [index, u] of [0.22, 0.72].entries()) {
    if (index) {
      await page.setViewportSize(touch ? { width: 844, height: 390 } : { width: 1000, height: 720 });
      await tick(page, 2);
    }
    await fixture(page, [{ ...base, type: 'kite', x: 590, y: 120, v: 0.6, col: ['#ff5a5a', '#ffd21f'] }]);
    if (index) await page.evaluate(() => window.__wbDebug!.setSceneCamera({ x: 450, y: 300, zoom: 1.2, ax: 0.55, ay: 0.5 }));
    const g = (await state(page))[0];
    if (g.type !== 'kite') throw new Error('expected kite fixture');
    const initialKitePaint = await kitePaintY(page);
    expect(initialKitePaint.count).toBeGreaterThan(5);
    const point = stringPoint(g, u);
    const intactString = await cutPatch(page, point);
    await activate(page, point, touch);
    const cut = (await state(page))[0];
    expect(cut).toMatchObject({ type: 'kite', cut: { elapsed: 0 } });
    if (cut.type !== 'kite' || !cut.cut) throw new Error('expected cut kite');
    expect(cut.cut.u).toBeCloseTo(u, 2);
    expect(Math.hypot(cut.cut.point.x - point.x, cut.cut.point.y - point.y)).toBeLessThan(2);
    expect(changedPixels(intactString, await cutPatch(page, point)),
      'a visible gap removes multiple string pixels at this exact touch location before any tick').toBeGreaterThanOrEqual(3);
    cuts.push(cut.cut.point);
    const savedPoint = cut.cut.point;
    await tick(page, 12);
    const before = await state(page);
    await activate(page, point, touch); await activate(page, point, touch);
    expect(await state(page)).toEqual(before);
    await attachment(page, info, `kite-cut-${index}-released`);
    await tick(page, 35);
    const flying = (await state(page))[0];
    expect(flying).toMatchObject({ type: 'kite', cut: { point: savedPoint } });
    const escapedKitePaint = await kitePaintY(page);
    expect(escapedKitePaint.count).toBeGreaterThan(5);
    expect(escapedKitePaint.y, 'the painted kite flies upward after release').toBeLessThan(initialKitePaint.y - 15);
    await attachment(page, info, `kite-cut-${index}-flying`);
    await tick(page, 100); expect(await state(page)).toEqual([]);
  }
  expect(Math.hypot(cuts[0].x - cuts[1].x, cuts[0].y - cuts[1].y)).toBeGreaterThan(100);
  await page.evaluate(() => window.__wbDebug!.setSceneCamera({ x: 400, y: 300, zoom: 1, ax: 0.5, ay: 0.5 }));
  // Right mouse button remains a gameplay action and must not activate a decoration.
  if (!touch) {
    await fixture(page, [{ ...base, type: 'castle', x: 600, y: 575, fall: 0 }]);
    const p = await project(page, { x: 600, y: 555 });
    await page.mouse.click(p.x, p.y, { button: 'right' });
    expect((await state(page))[0]).toMatchObject({ type: 'castle', fall: 0 });
  }
  await fixture(page, []);
  const beforeJump = await page.evaluate(() => window.__wbDebug!.online.world().blobs.map(b => b.y));
  if (touch) {
    const size = page.viewportSize()!;
    await page.touchscreen.tap(size.width * 0.8, size.height * 0.8);
  } else await page.keyboard.press('w');
  await tick(page, 3);
  const afterJump = await page.evaluate(() => window.__wbDebug!.online.world().blobs.map(b => b.y));
  expect(afterJump[touch ? 1 : 0], 'normal jump input still reaches the match').toBeLessThan(beforeJump[touch ? 1 : 0]);
  await tick(page, 90);
  // Place a visible castle directly under the real pause button: native UI taps must not reach scenery.
  const button = await page.locator('#menubtn').boundingBox();
  if (!button) throw new Error('pause button missing');
  const center = { x: button.x + button.width / 2, y: button.y + button.height / 2 };
  const castleBehindButton = await page.evaluate(p => {
    const v = window.__wbDebug!.sceneView();
    return { x: (p.x - v.ox) / v.s, y: (p.y - v.oy) / v.s + 20 };
  }, center);
  await fixture(page, [{ ...base, type: 'castle', ...castleBehindButton, fall: 0 }]);
  if (touch) await page.touchscreen.tap(center.x, center.y); else await page.mouse.click(center.x, center.y);
  expect((await state(page))[0]).toMatchObject({ type: 'castle', fall: 0 });
  await expect(page.locator('#p-resume')).toBeVisible();
  expect(errors).toEqual([]);
});
