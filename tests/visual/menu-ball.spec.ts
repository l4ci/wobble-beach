import { expect, test, type Page } from '@playwright/test';
import { homeBallPlacement } from '../../src/render/menu-ball';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

async function boot(page: Page) {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    const profiles = JSON.parse(localStorage.getItem('bv.profiles')!);
    profiles[0].stats.gold = 1000; profiles[0].stats.goldEarned = 1000;
    profiles[0].ball = 11; // earth, deliberately different from the last server's default
    localStorage.setItem('bv.profiles', JSON.stringify(profiles));
  }, PRESETS.playerGold);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, 10_000);
  // The ball placement follows the Credits link width, so measure only once Fredoka has replaced the fallback font.
  await page.evaluate(() => Promise.all([document.fonts.load('400 16px Fredoka'), document.fonts.load('700 16px Fredoka')]).then(() => document.fonts.ready));
  await finishAnimations(page);
  await page.evaluate(() => window.__tick(5));
  await expect.poll(async () => {
    const widths = [];
    for (let i = 0; i < 2; i++) { widths.push(await page.evaluate(() => { window.__tick(1); return document.querySelector('#m-step1 .credlink')!.getBoundingClientRect().width; })); }
    return widths[0] === widths[1];
  }).toBe(true);
}

async function homeBounds(page: Page) {
  const layout = await page.evaluate(() => {
    const obstacles = ['.menu-brand', '.stack', '.dock', '.credlink', '.news-panel', '.news-icon'].flatMap(selector => {
      const b = document.querySelector(selector === '.menu-brand' ? '#m-brand .menu-brand' : `#m-step1 ${selector}`)!.getBoundingClientRect();
      return b.width > 0 && b.height > 0 ? [{ left: b.left, top: b.top, right: b.right, bottom: b.bottom }] : [];   // the panel or the icon is display:none on the other layout
    });
    return { width: innerWidth, height: innerHeight, obstacles };
  });
  const prop = homeBallPlacement(layout.width, layout.height, 200, layout.obstacles), v = prop.transform!;
  const x = prop.ball.x * v.s + v.ox, y = prop.ball.y * v.s + v.oy, radius = 28 * v.s;
  for (const b of layout.obstacles) expect(x + radius <= b.left || x - radius >= b.right || y + radius <= b.top || y - radius >= b.bottom, 'ball clears visible menu chrome').toBe(true);
  return { x, y, radius };
}

async function wardrobeBounds(page: Page) {
  const v = await page.evaluate(() => window.__wbDebug!.sceneView());
  return { x: 106 * v.s + v.ox, y: 472 * v.s + v.oy, radius: 28 * v.s };
}

async function ballPixels(page: Page, ball: { x: number; y: number; radius: number }) {
  return page.evaluate(({ x, y, radius }) => {
    const c = document.querySelector<HTMLCanvasElement>('#c')!, ctx = c.getContext('2d')!, dpr = c.width / innerWidth;
    const sample = ctx.getImageData(Math.round((x - radius) * dpr), Math.round((y - radius) * dpr), Math.round(radius * 2 * dpr), Math.round(radius * 2 * dpr));
    const data = sample.data;
    let hash = 0, painted = 0, total = 0;
    for (let i = 0; i < data.length; i += 4) {
      const px = i / 4 % sample.width - sample.width / 2, py = Math.floor(i / 4 / sample.width) - sample.height / 2;
      // Compare only opaque ball paint; the sand in the square's corners moves with the camera.
      if (px * px + py * py > (radius * dpr * 0.8) ** 2) continue;
      total++;
      hash = (Math.imul(hash, 31) + data[i] * 3 + data[i + 1] * 5 + data[i + 2] * 7) | 0;
      // Every ball skin here has dark/blue/white paint; bare sand has R>200,G>150,B<180.
      if (data[i] < 150 || data[i + 2] > 190) painted++;
    }
    return { hash, painted: painted / total };
  }, ball);
}

for (const [width, height] of [[1280, 800], [1024, 768], [1024, 1366], [844, 390], [393, 851], [320, 568]]) {
  test(`equipped scene ball, live locked preview and stable return ${width}x${height} @desktop`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    const home = await homeBounds(page), original = await ballPixels(page, home);
    expect(original.painted, 'equipped ball actually paints the sand patch').toBeGreaterThan(0.12);
    await page.click('#m-inv1');
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await finishAnimations(page);
    // Fake frames do not deliver native ResizeObserver callbacks. Let the scene
    // layout observe the finished panel before advancing its camera tween.
    await page.evaluate(() => new Promise<void>(resolve => {
      const observer = new ResizeObserver(() => { observer.disconnect(); resolve(); });
      observer.observe(document.querySelector('#cardwrap')!);
    }));
    await page.evaluate(() => window.__tick(25));
    const wardrobe = await wardrobeBounds(page);
    const saved = await ballPixels(page, wardrobe);
    expect(saved.painted).toBeGreaterThan(0.12);
    const chrome = await page.evaluate(() => ['#cardwrap', '.cardwrap > .ptitle', '#inv-back'].map(selector => {
      const b = document.querySelector(selector)!.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
    }));
    for (const b of chrome) expect(wardrobe.x + wardrobe.radius <= b.left || wardrobe.x - wardrobe.radius >= b.right || wardrobe.y + wardrobe.radius <= b.top || wardrobe.y - wardrobe.radius >= b.bottom).toBe(true);
    await page.click('[data-chip="ball"]');
    await page.click('.inv-main[data-part="ball:donut"]');
    await page.evaluate(() => window.__tick(1));
    expect((await ballPixels(page, wardrobe)).hash, 'unowned preview updates painted ball immediately').not.toBe(saved.hash);
    await page.click('#inv-no');
    await page.evaluate(() => window.__tick(1));
    expect(await wardrobeBounds(page), 'preview cancellation keeps the settled camera').toEqual(wardrobe);
    expect((await ballPixels(page, wardrobe)).hash, 'No restores equipped ball').toBe(saved.hash);
    await page.click('.inv-main[data-part="ball:donut"]');
    await page.click('#inv-buy');
    await page.evaluate(() => window.__tick(1));
    const bought = await ballPixels(page, wardrobe);
    expect(bought.hash).not.toBe(saved.hash);
    await page.click('[data-chip="head-top"]');
    await page.evaluate(() => window.__tick(1));
    expect(await wardrobeBounds(page), 'category changes do not move camera').toEqual(wardrobe);
    await page.click('#inv-back');
    // Finish menu chrome only; deliberately leave the 350ms scene-camera return running.
    await finishAnimations(page);
    const frames = [];
    for (const n of [1, 5, 25]) {
      await page.evaluate(n => window.__tick(n), n);
      const b = await homeBounds(page);
      expect(b).toEqual(home);
      const pixels = await ballPixels(page, b);
      expect(pixels.painted).toBeGreaterThan(0.12);
      frames.push(pixels.hash);
    }
    expect(new Set(frames).size, 'home ball remains stationary through return tween').toBe(1);
    expect(frames[0], 'home displays newly purchased ball').not.toBe(original.hash);
    await page.screenshot({ path: info.outputPath('equipped-menu-ball.png') });
    await page.reload();
    await waitForBuildBoot(page, 10_000);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await finishAnimations(page);
    await expect.poll(async () => {
      await page.evaluate(() => window.__tick(1));
      return (await ballPixels(page, await homeBounds(page))).hash;
    }, { message: 'saved equipment survives reload in a painted frame' }).toBe(frames[0]);
  });
}
