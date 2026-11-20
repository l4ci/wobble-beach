import { expect, test, type Page } from '@playwright/test';
import { GROUND } from '../../src/config/constants';
import { HOME_BLOB_X } from '../../src/game/camera';
import { homeLayout } from './home-scene';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { BOOT_TIMEOUT_MS, waitForBuildBoot } from './wait-for-state';

/** Browser projects: tagged @desktop, so it runs on the desktop and webkit projects (1280x800). The home-ball placement is mirrored in home-scene.ts. Random ball and colour (#577): wardrobe tiles, reroll clicks, persistence and the main-menu reroll targets. */
const OWNED = ['ball:white', 'ball:donut', 'ball:disco', 'color:Pink', 'color:Gold'];
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities') ?? '[]')[0]);

async function boot(page: Page, extra: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(({ preset, owned, extra }) => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    const profiles = JSON.parse(localStorage.getItem('bv.profiles')!);
    profiles[0].stats = { gold: 1000, goldEarned: 1000 };
    profiles[0].inventory = [...(profiles[0].inventory ?? ['bumps']), ...owned];
    Object.assign(profiles[0], extra);
    localStorage.setItem('bv.profiles', JSON.stringify(profiles));
  }, { preset: PRESETS.playerGold, owned: OWNED, extra });
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, BOOT_TIMEOUT_MS);
  await page.evaluate(() => Promise.all([document.fonts.load('400 16px Fredoka'), document.fonts.load('700 16px Fredoka')]).then(() => document.fonts.ready));
  await finishAnimations(page);
  await page.evaluate(() => window.__tick(5));
}

/** Canvas position of the resting menu ball, computed with the same placement rules the app uses. */
async function menuBallPoint(page: Page) {
  const prop = (await homeLayout(page)).placement, v = prop.transform!;
  return { x: prop.ball.x * v.s + v.ox, y: prop.ball.y * v.s + v.oy };
}
async function blobPoint(page: Page) {
  // The home shows blob 0 in the middle of the field (HOME_BLOB_X), drawn through the home camera.
  return page.evaluate(({ ground, x }) => { const v = window.__wbDebug!.sceneView(); return { x: x * v.s + v.ox, y: (ground - 31) * v.s + v.oy }; }, { ground: GROUND, x: HOME_BLOB_X });
}
/** Clicks the free scene, not a control. The page handles the click through the document pointerdown listener. */
const clickScene = async (page: Page, p: { x: number; y: number }) => { await page.mouse.click(p.x, p.y); await page.evaluate(() => window.__tick(2)); };

test.describe('wardrobe Random tiles @desktop', () => {
  test('Random ball: equip, reroll while worn, persist, a concrete ball turns it off', async ({ page }) => {
    await boot(page);
    await page.click('#m-inv1'); await page.click('[data-chip="ball"]');
    const random = page.locator('.inv-main[data-part="random"]');
    await expect(page.locator('#inv-grid .inv-main').first()).toHaveAttribute('data-part', 'random');
    await expect(random).toHaveAttribute('aria-pressed', 'false');
    await expect(random.locator('.inv-dice')).toHaveCount(1);
    await random.click();
    await expect(random).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await stored(page)).ballRandom).toBe(true);
    const owned = ((await stored(page)).inventory as string[]).filter(id => id.startsWith('ball:'));
    const first = (await stored(page)).ball;
    expect(owned).toContain(first);
    await random.click();   // already worn: reroll, never the same pick while several are owned
    await expect.poll(async () => (await stored(page)).ball).not.toBe(first);
    expect(owned).toContain((await stored(page)).ball);
    await page.reload();
    // The reload restores the open wardrobe from the URL, so only the category needs selecting.
    await expect(page.locator('#m-inventory')).toBeVisible();
    await page.click('[data-chip="ball"]');
    await expect(page.locator('.inv-main[data-part="random"]')).toHaveAttribute('aria-pressed', 'true');
    await page.click('.inv-main[data-part="ball:white"]');
    await page.click('#inv-buy');   // selecting only previews; Equip wears it (#1237)
    await expect.poll(async () => (await stored(page)).ballRandom).toBeUndefined();
    expect(await stored(page)).toMatchObject({ ball: 'ball:white' });
    await expect(page.locator('.inv-main[data-part="random"]')).toHaveAttribute('aria-pressed', 'false');
  });

  test('Random colour: equip, reroll, only owned colours, a concrete colour turns it off', async ({ page }) => {
    // The profile save is queued behind a promise, so localStorage lags the click. Count the identity writes and read the colour only once the write of the click has landed; otherwise `prev` can be one pick behind the live colour.
    await page.addInitScript(() => {
      const w = window as unknown as { __idWrites: number };
      w.__idWrites = 0;
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) { if (key === 'bv.identities') w.__idWrites++; return setItem.call(this, key, value); };
    });
    const writes = (): Promise<number> => page.evaluate(() => (window as unknown as { __idWrites: number }).__idWrites);
    const clickAndSettle = async (random: ReturnType<Page['locator']>) => {
      const before = await writes();
      await random.click();
      await expect.poll(writes).toBeGreaterThan(before);
    };
    await boot(page);
    await page.click('#m-inv1'); await page.click('[data-chip="color"]');
    const random = page.locator('.inv-main[data-part="random"]');
    await expect(random).toContainText(/Zufall|Random/);   // a tile now names itself by its text (#1122)
    await clickAndSettle(random);
    await expect(random).toHaveAttribute('aria-pressed', 'true');
    const ownedColors = ['Rot', 'Blau', 'Grün', 'Gelb', 'Orange', 'Pink', 'Gold'];
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const prev = (await stored(page)).color;
      await clickAndSettle(random);
      const c = (await stored(page)).color;
      expect(c, 'a reroll never returns the worn colour').not.toBe(prev);
      expect(ownedColors).toContain(c); seen.add(c); }
    expect(seen.size).toBeGreaterThan(1);
    await page.click('.inv-main[data-part="Rot"]');
    await page.click('#inv-buy');   // selecting only previews; Equip wears it (#1237)
    await expect.poll(async () => (await stored(page)).colorRandom).toBeUndefined();
    expect(await stored(page)).toMatchObject({ color: 'Rot' });
  });
});

test.describe('main menu reroll targets @desktop', () => {
  test('click on the menu ball rerolls only while Random ball is on', async ({ page }) => {
    await boot(page, { ball: 'ball:white' });
    const before = (await stored(page)).ball;
    await clickScene(page, await menuBallPoint(page));
    expect((await stored(page)).ball, 'flag off: nothing changes').toBe(before);
  });
  test('click on the menu ball rerolls the ball, a click on blob 0 the colour', async ({ page }) => {
    await boot(page, { ball: 'ball:white', ballRandom: true, colorRandom: true });
    const first = await stored(page);
    expect(first).toMatchObject({ ballRandom: true, colorRandom: true });
    await clickScene(page, await menuBallPoint(page));
    await expect.poll(async () => (await stored(page)).ball).not.toBe(first.ball);
    const afterBall = await stored(page);
    expect(afterBall.color).toBe(first.color);
    await clickScene(page, await blobPoint(page));
    await expect.poll(async () => (await stored(page)).color).not.toBe(afterBall.color);
    expect((await stored(page)).ball).toBe(afterBall.ball);
  });
});
