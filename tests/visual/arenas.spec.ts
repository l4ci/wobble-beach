import { expect, test, type Page } from '../support/test';
import { PRESETS, withDevice } from './presets';
import { bootPage, seedPage } from './boot-page';
import { collectErrors } from '../support/page-errors';
import { ARENAS } from '../../src/config/arenas';
import { BOOT_TIMEOUT_MS, waitForBuildBoot } from './wait-for-state';
import { startMatch } from './menu-entry';

test.use({ locale: 'de-DE' });
const ticks = (page: Page, n: number) => page.evaluate((n) => window.__tick(n), n);
async function start(page: Page, arena: number, daytime: number, mode = 'button', fontHeld = false) {
  const preset = withDevice(PRESETS.player!, mode === 'keyboard' ? 'wasd' : 'touch'),
    settings = JSON.parse(preset['bv.settings']!);
  settings.fx = { ...settings.fx, gimmicks: true, clouds: true, sea: true, sun: true, shadows: true };
  settings.custom = { ...settings.custom, on: true, arena, daytime };
  settings.touchJump = mode;
  preset['bv.settings'] = JSON.stringify(settings);
  if (fontHeld) {
    // A held font also holds the load event, which `bootPage` waits for.
    await seedPage(page, { preset, clock: 'deterministic' });
    await page.goto('/dist/index.html?wbdebug=1', { waitUntil: 'domcontentloaded' });
    await waitForBuildBoot(page, BOOT_TIMEOUT_MS);
  } else await bootPage(page, { preset, clock: 'deterministic' });
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await ticks(page, 5);
  await startMatch(page);
  await expect
    .poll(async () => {
      await ticks(page, 1);
      return page.evaluate(() => window.__wbDebug!.online.world().phase);
    })
    .not.toBe('menu');
  await ticks(page, 220);
}
for (const mode of ['button', 'stick'])
  test(`a tapped crab flees, and only a touch on a control moves and jumps, ${mode} jump @mobile`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await start(page, 0, 2, mode);
    const world = () =>
      page.evaluate(() => {
        const w = window.__wbDebug!.online.world();
        return { x: w.blobs[0].x, y: w.blobs[0].y };
      });
    /** Two crabs, at these places of the world. */
    const put = (at: readonly { x: number; y: number }[]) => page.evaluate(at => window.__wbDebug!.setGimmicks(
      at.map(({ x, y }) => ({ type: 'crab', variant: 'blue', x, y, dir: 1, v: 1.5, t: 0, done: false }))), at);
    const view = () => page.evaluate(() => { const { ox, oy, s } = window.__wbDebug!.sceneView(); return { ox, oy, s }; });
    const scares = () => page.evaluate(() => window.__wbDebug!.gimmicks().map((g) => g.scare));
    const contact = async (type: string, id: number, pt: { x: number; y: number }) =>
      page
        .locator('canvas')
        .first()
        .dispatchEvent(type, {
          pointerType: 'touch',
          pointerId: id,
          clientX: pt.x,
          clientY: pt.y,
          buttons: type === 'pointerup' ? 0 : 1,
          button: 0,
          bubbles: true,
          isPrimary: id === 11,
        });

    // In the open sand a tap scares the crab and is no move and no jump: one person's tap counts on a control (#3247).
    const sand = [215, 585].map(x => ({ x, y: 565 })), { ox, oy, s } = await view();
    await put(sand);
    const still = await world();
    for (const [i, crab] of sand.entries()) {
      await page.touchscreen.tap(ox + crab.x * s, oy + crab.y * s);
      expect((await scares())[i]).toBe(90);
    }
    await ticks(page, 4);
    expect(await world()).toEqual(still);

    // A crab that runs under a control is scared by the touch, and the control works all the same.
    const centre = async (id: string) => {
      const box = (await page.locator(id).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const l = await centre('#stick'), r = mode === 'button' ? await centre('#jumpbtn') : l;
    const now = await view();
    await put([l, r].map(pt => ({ x: (pt.x - now.ox) / now.s, y: (pt.y - now.oy) / now.s })));
    const prev = await world();
    await contact('pointerdown', 11, l);
    expect((await scares())[0]).toBe(90);
    await contact('pointermove', 11, { x: l.x + 55, y: l.y - (mode === 'stick' ? 50 : 0) });
    if (mode === 'button') {
      await contact('pointerdown', 12, r);
      expect((await scares())[1]).toBe(90);
    }
    await ticks(page, 4);
    const after = await world();
    expect(after.x).toBeGreaterThan(prev.x);
    expect(after.y).toBeLessThan(prev.y);
    await contact('pointerup', 11, l);
    if (mode === 'button') await contact('pointerup', 12, r);
    expect(errors).toEqual([]);
  });

test('palm drops only available coconuts and saves the real count @desktop', async ({ page }) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.requestPointerLock = () => { Reflect.set(window, '__lockAsked', true); return Promise.resolve(); };
  });
  await page.setViewportSize({ width: 1000, height: 600 });
  await start(page, 0, 2, 'keyboard');
  const count = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.stats.prof0001') ?? '{}').secret?.coconuts ?? 0);
  for (let i = 0; i < 5; i++) await page.mouse.click(876, 112);
  await expect.poll(count).toBe(3);
  await ticks(page, 155);
  for (let i = 0; i < 2; i++) await page.mouse.click(876, 112);
  await expect.poll(count).toBe(5);
  expect(await page.evaluate(() => Reflect.has(window, '__lockAsked')), 'a keyboard player clicks without a pointer lock').toBe(false);
  expect(errors).toEqual([]);
});

for (const [arena, counter, x, y] of [
  [1, 'windows', 65, 263],
  [5, 'cactus', 205, 360],
  [6, 'lanterns', 163, 124],
  [7, 'radio', 892, 257],
  [8, 'beacon', 818, 189],
] as const) {
  test(`arena tap records one discovery for ${counter} @desktop`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 1000, height: 600 });
    await start(page, arena, 5, 'keyboard');
    await page.mouse.click(x, y);
    const count = () =>
      page.evaluate((id) => JSON.parse(localStorage.getItem('bv.stats.prof0001') ?? '{}').secret?.[id] ?? 0, counter);
    await expect.poll(count).toBe(1);
    expect(errors).toEqual([]);
  });
}

/** Records font and width of each board the stadium paints: the art is cached, so every entry is one real paint. */
const recordBoards = (page: Page) => page.addInitScript(() => {
  const boards: { font: string; width: number }[] = [];
  Reflect.set(window, '__boards', boards);
  const fillText = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (text: string, ...rest: [number, number, number?]) {
    if (text === 'WOBBLE BEACH') boards.push({ font: this.font, width: this.measureText(text).width });
    fillText.call(this, text, ...rest);
  };
});
const boards = (page: Page) => page.evaluate(() => Reflect.get(window, '__boards') as { font: string; width: number }[]);
const loadedFaces = (page: Page) => page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded' && /^"?Luckiest Guy"?$/.test(f.family)).length);
const BOARDS = 8, BOARD_WIDTH = 148;

test('stadium boards show the display font with space on both sides, also when it arrives late @desktop', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1000, height: 600 });
  await recordBoards(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/luckiest-guy-latin(?!-ext).*\.woff2/, async (route) => { await held; await route.continue(); });
  await start(page, 2, 2, 'keyboard', true);
  const early = await boards(page);
  expect(early, 'painted once while the font is missing').toHaveLength(BOARDS);

  // A name with "Ł" loads the latin-ext file of the family, which has no letters for the boards.
  await page.evaluate(() => document.fonts.load('16px "Luckiest Guy"', 'Ł'));
  expect(await loadedFaces(page), 'only latin-ext is loaded').toBe(1);
  await ticks(page, 5);
  expect(await boards(page), 'not painted again for latin-ext').toHaveLength(BOARDS);

  release();
  // Not `waitForFunction`: the test clock holds the frames it polls on.
  await expect.poll(() => loadedFaces(page)).toBe(2);
  await ticks(page, 5);
  const all = await boards(page), late = all.slice(BOARDS);
  expect(late, 'painted again exactly once').toHaveLength(BOARDS);
  for (const { font, width } of late) {
    expect(font).toContain('Luckiest Guy');
    expect(width, 'the font changed the lettering').not.toBeCloseTo(early[0]!.width, 1);
    expect((BOARD_WIDTH - width) / 2, 'space on each side of the board').toBeGreaterThan(8);
  }
  expect(errors).toEqual([]);
});

/** `undefined` is the original beach, which a replay from before the arenas still shows. */
const SCENES = [...ARENAS, undefined];
test('the shade beside the court darkens only the sand and fades in, in every arena @desktop', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 0, 2, 'keyboard');
  const measured = await page.evaluate((scenes) => {
    const debug = window.__wbDebug!, session = debug.session(), view = debug.sceneView();
    const canvas = document.querySelector('canvas')!, ctx = canvas.getContext('2d')!, k = canvas.width / innerWidth;
    const X = (x: number) => Math.round((view.ox + x * view.s) * k), Y = (y: number) => Math.round((view.oy + y * view.s) * k);
    // The attract scene is the same picture without poles and shade, so the difference is exactly what they paint.
    const paint = (bounds: boolean) => {
      session.attract = bounds ? null : { prevMode: session.mode };
      debug.paintScene();
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const result = [];
    for (const arena of scenes) for (const daytime of ['noon', 'deepnight'] as const) {
      session.arena = arena;
      debug.pinDaytime(daytime);
      // A cached layer is drawn directly on its first frame and copied from the second one on, which rounds some pixels differently.
      for (let i = 0; i < 2; i++) paint(true);
      const plain = paint(false), bounded = paint(true);
      let above = 0;
      for (let y = 0; y < Y(465) - 1; y++) for (let x = 0; x < canvas.width; x++) {
        if (x >= X(-6) && x <= X(833)) continue; // the poles, and the right flag that flies outwards
        const i = (y * canvas.width + x) * 4;
        if ([0, 1, 2].some((c) => plain[i + c] !== bounded[i + c])) above++;
      }
      /** Brightness of a small patch of sand near the lower edge, as a share of the same patch without shade. */
      const sand = (at: number) => {
        let lit = 0, shaded = 0;
        for (let y = Y(560); y < Y(595); y++) for (let x = X(at) - 3; x <= X(at) + 3; x++) for (let c = 0; c < 3; c++) {
          const i = (y * canvas.width + x) * 4 + c;
          lit += plain[i]!;
          shaded += bounded[i]!;
        }
        return shaded / lit;
      };
      result.push({ scene: `${arena ?? 'original beach'} ${daytime}`, above, court: [sand(20), sand(780)], left: [-5, -20, -40, -60].map(sand), right: [805, 820, 840, 860].map(sand) });
    }
    return result;
  }, SCENES);

  expect(measured).toHaveLength(SCENES.length * 2);
  for (const { scene, above, court, left, right } of measured) {
    expect.soft(above, `${scene}: pixels changed in the sky, the water and the scenery`).toBe(0);
    for (const share of court) expect.soft(share, `${scene}: the court itself keeps its light`).toBe(1);
    for (const side of [left, right]) {
      expect.soft(side[0], `${scene}: no step at the pole`).toBeGreaterThan(0.97);
      for (let i = 1; i < side.length; i++) expect.soft(side[i], `${scene}: darker further out`).toBeLessThan(side[i - 1]! - 0.01);
      expect.soft(side.at(-1), `${scene}: clearly darker than the court`).toBeLessThan(0.9);
    }
  }
  expect(errors).toEqual([]);
});
