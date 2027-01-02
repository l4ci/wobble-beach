import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { homeLayout } from './home-scene';
import { PRESETS, unlockedWardrobe } from './presets';
import { finishAnimations } from './scenarios';
import { BOOT_TIMEOUT_MS, waitForBuildBoot } from './wait-for-state';
import { legacyBall } from '../../src/data/balls';
import { editProfiles } from './seed-save';
import { pickTab } from './wardrobe-tabs';

async function boot(page: Page, groundEffects = false) {
  const earth = legacyBall(11)!;   // earth, deliberately different from the last server's default
  const preset = editProfiles(unlockedWardrobe(PRESETS.playerGold), p => ({
    ...p, ball: earth, inventory: [...(p.inventory as string[]), earth], stats: { ...(p.stats as object), gold: 1000, goldEarned: 1000 },
  }));
  await seedPage(page, { preset, clock: 'deterministic' }, ({ groundEffects }) => {
    if (groundEffects) {
      const settings = JSON.parse(localStorage.getItem('bv.settings')!);
      settings.muted = false;
      settings.musicVolume = 0;   // the sound counts below are ground sounds; the menu music (#2315) would start a source of its own
      settings.fx = { ...settings.fx, sea: true, particles: true, gimmicks: false, sun: false, clouds: false };
      localStorage.setItem('bv.settings', JSON.stringify(settings));
    }
  }, { groundEffects });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, BOOT_TIMEOUT_MS);
  // The ball placement follows the home chrome's text widths, so measure only once Fredoka has replaced the fallback font.
  await page.evaluate(() => Promise.all([document.fonts.load('400 16px Fredoka'), document.fonts.load('700 16px Fredoka')]).then(() => document.fonts.ready));
  await finishAnimations(page);
  await page.evaluate(() => window.__tick(5));
  await expect.poll(async () => {
    const widths = [];
    for (let i = 0; i < 2; i++) { widths.push(await page.evaluate(() => { window.__tick(1); return document.querySelector('#m-step1 .home-top')!.getBoundingClientRect().width; })); }
    return widths[0] === widths[1];
  }).toBe(true);
}

async function homeBounds(page: Page) {
  const layout = await homeLayout(page), prop = layout.placement, v = prop.transform!;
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
    await pickTab(page, 'head-top');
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
    await waitForBuildBoot(page, BOOT_TIMEOUT_MS);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await finishAnimations(page);
    await expect.poll(async () => {
      await page.evaluate(() => window.__tick(1));
      return (await ballPixels(page, await homeBounds(page))).hash;
    }, { message: 'saved equipment survives reload in a painted frame' }).toBe(frames[0]);
  });
}


for (const [width, height] of [[1280, 800], [393, 851]]) {
  test(`home object clicks have no ground sound ${width}x${height} @desktop`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      Object.assign(window, { __groundSoundNodes: 0 });
      for (const name of ['createOscillator', 'createBufferSource'] as const) {
        const original = AudioContext.prototype[name] as () => AudioNode;
        (AudioContext.prototype as unknown as Record<string, () => AudioNode>)[name] = function (this: AudioContext) {
          (window as unknown as { __groundSoundNodes: number }).__groundSoundNodes++;
          return original.call(this);
        };
      }
    });
    await boot(page, true);
    const ball = await homeBounds(page);
    const wobble = await page.evaluate(() => {
      const v = window.__wbDebug!.sceneView();
      return { x: 400 * v.s + v.ox, y: 445 * v.s + v.oy };
    });
    // The placement fallback can clip the prop on a narrow phone. Click its visible paint.
    const ballPoint = { x: Math.max(1, Math.min(width - 1, ball.x)), y: Math.max(1, Math.min(height - 1, ball.y)) };
    expect(Math.hypot(ballPoint.x - ball.x, ballPoint.y - ball.y), 'visible click lies inside the painted ball').toBeLessThan(ball.radius);
    const nodes = () => page.evaluate(() => (window as unknown as { __groundSoundNodes: number }).__groundSoundNodes);
    // The figure is a button to the wardrobe (#3262), so a click on it never reaches the ground.
    expect(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.closest('button')?.id, wobble), 'the figure is its own button').toBe('m-figure');
    for (const point of [ballPoint]) {
      expect(await page.evaluate(p => {
        const target = document.elementFromPoint(p.x, p.y);
        return { present: !!target, control: !!target?.closest('button, input, select, .cardwrap, .modebtn, .slot, .chip, .pfchip') };
      }, point), 'object click reaches the page clear of menu controls').toEqual({ present: true, control: false });
      const before = await nodes();
      await page.mouse.click(point.x, point.y);
      expect(await nodes(), 'painted home object occludes ground audio').toBe(before);
    }
    await page.evaluate(() => window.__tick(1));
    await page.screenshot({ path: info.outputPath('home-object-clicks.png') });
    // Positive control on a free patch, away from the two painted objects and menu controls.
    const sand = await page.evaluate(({ ball, wobble }) => {
      const v = window.__wbDebug!.sceneView();
      for (let y = Math.max(0, 480 * v.s + v.oy); y < innerHeight; y += 8) {
        for (let x = 16; x < innerWidth - 16; x += 8) {
          if (Math.abs(x - wobble.x) < 60 * v.s || Math.hypot(x - ball.x, y - ball.y) < ball.radius + 16) continue;
          const target = document.elementFromPoint(x, y);
          if (target && !target.closest('button, input, select, .cardwrap, .modebtn, .slot, .chip, .pfchip')) return { x, y };
        }
      }
      throw new Error('no free sand patch found');
    }, { ball, wobble });
    const before = await nodes();
    await page.mouse.click(sand.x, sand.y);
    expect(await nodes(), 'free sand still plays sound').toBeGreaterThan(before);
  });
}
