import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { bootPage } from './boot-page';
import { collectErrors } from './errors';
import { openPlay } from './menu-entry';

test.use({ locale: 'de-DE' });
const ticks = (page: Page, n: number) => page.evaluate((n) => window.__tick(n), n);
async function start(page: Page, arena: number, daytime: number, mode = 'button') {
  const preset = { ...PRESETS.player },
    settings = JSON.parse(preset['bv.settings']!);
  settings.fx = { ...settings.fx, gimmicks: true, clouds: true, sea: true, sun: true, shadows: true };
  settings.custom = { ...settings.custom, on: true, arena, daytime };
  settings.touchJump = mode;
  settings.devs = [mode === 'keyboard' ? 'wasd' : 'touch', 'arrows'];
  preset['bv.settings'] = JSON.stringify(settings);
  await bootPage(page, { preset, clock: 'deterministic' });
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
