import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { bootPage, seedPage } from './boot-page';
import { collectErrors } from './errors';
import { openPlay } from './menu-entry';
import { BOOT_TIMEOUT_MS, waitForBuildBoot } from './wait-for-state';

test.use({ locale: 'de-DE' });
const ticks = (page: Page, n: number) => page.evaluate((n) => window.__tick(n), n);
async function start(page: Page, arena: number, daytime: number, mode = 'button', fontHeld = false) {
  const preset = { ...PRESETS.player },
    settings = JSON.parse(preset['bv.settings']!);
  settings.fx = { ...settings.fx, gimmicks: true, clouds: true, sea: true, sun: true, shadows: true };
  settings.custom = { ...settings.custom, on: true, arena, daytime };
  settings.touchJump = mode;
  settings.devs = [mode === 'keyboard' ? 'wasd' : 'touch', 'arrows'];
  preset['bv.settings'] = JSON.stringify(settings);
  if (fontHeld) {
    // A held font also holds the load event, which `bootPage` waits for.
    await seedPage(page, { preset, clock: 'deterministic' });
    await page.goto('/dist/index.html?wbdebug=1', { waitUntil: 'domcontentloaded' });
    await waitForBuildBoot(page, BOOT_TIMEOUT_MS);
  } else await bootPage(page, { preset, clock: 'deterministic' });
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await ticks(page, 5);
  await openPlay(page);
  await page.click('.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await expect
    .poll(async () => {
      await ticks(page, 1);
      return page.evaluate(() => window.__wbDebug!.online.world().phase);
    })
    .not.toBe('menu');
  await ticks(page, 220);
}
for (const mode of ['button', 'stick'])
  test(`crab under a touch still allows movement and a ${mode} jump @mobile`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await start(page, 0, 2, mode);
    const world = () =>
      page.evaluate(() => {
        const w = window.__wbDebug!.online.world();
        return { x: w.blobs[0].x, y: w.blobs[0].y };
      });
    const pair = () =>
      page.evaluate(() => {
        const d = window.__wbDebug!,
          v = d.sceneView();
        d.setGimmicks([215, 585].map((x) => ({ type: 'crab', variant: 'blue', x, y: 565, dir: 1, v: 1.5, t: 0, done: false })));
        return [215, 585].map((x) => ({ x: v.ox + x * v.s, y: v.oy + 565 * v.s }));
      });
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
    const [l, r] = await pair();
    if (mode === 'button') {
      const before = await world();
      await page.touchscreen.tap(r.x, r.y);
      expect((await scares())[1]).toBe(90);
      await ticks(page, 3);
      expect((await world()).y).toBeLessThan(before.y);
      await ticks(page, 89);
      await pair();
    }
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
  await page.setViewportSize({ width: 1000, height: 600 });
  await start(page, 0, 2, 'keyboard');
  const count = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.stats.prof0001') ?? '{}').secret?.coconuts ?? 0);
  for (let i = 0; i < 5; i++) await page.mouse.click(876, 112);
  await expect.poll(count).toBe(3);
  await ticks(page, 155);
  for (let i = 0; i < 2; i++) await page.mouse.click(876, 112);
  await expect.poll(count).toBe(5);
  expect(errors).toEqual([]);
});

test('a window that loses focus outside the test does not pause the match, a blur the test sends does @desktop', async ({ page }) => {
  await start(page, 0, 2, 'keyboard');
  const phase = () => page.evaluate(() => window.__wbDebug!.online.world().phase);
  // Focus that moves into a frame makes the browser itself send `blur` to the window, as another window in front does.
  const focused = await page.evaluate(() => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    frame.contentWindow!.focus();
    return document.activeElement === frame;
  });
  expect(focused).toBe(true);
  expect(await phase()).not.toBe('paused');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  expect(await phase()).toBe('paused');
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
