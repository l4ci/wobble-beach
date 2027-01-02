import { expect, test, type Page } from '../support/test';
import { collectPageErrors } from '../support/page-errors';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';

// #3000: two against two on one device, from its address: each line-up starts, and the match leads back to the set-up screen.

const URL = '/dist/en/index.html?wbdebug=1#';
/** Two gamepads the test can press: `window.__pads[slot]` holds the pressed buttons and `__padIds[slot]` its model, null = nothing there. */
async function boot(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const down: number[][] = [[], []]; const ids: (string | null)[] = ['pad 0', 'pad 1']; Object.assign(window, { __pads: down, __padIds: ids });
    navigator.getGamepads = () => down.map((d, index) => ids[index] === null ? null : ({ index, id: ids[index], connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: d.includes(i), touched: false, value: d.includes(i) ? 1 : 0 })) })) as unknown as (Gamepad | null)[];
  });
  await seedPage(page, { preset: PRESETS.player });
  await page.goto(`${URL}/play/2v2`);
  await expect(page.locator('#m-team')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
}
const place = (page: Page, p: number) => page.locator(`[data-place="${p}"]`);
/** Who plays the four places from left to right, as the match knows it: true = a bot. */
const bots = (page: Page) => page.evaluate(() => { const v = window.__wbDebug!.session().matchVariant; return v?.kind === 'team' ? [0, 2, 3, 1].map(p => v.bots[p]) : null; });
async function kickOff(page: Page): Promise<void> {
  await page.locator('#tm-go').click();
  await expect.poll(() => page.evaluate(() => { const m = window.__wbDebug!.session().match; return `${m.phase} ${m.blobs.length}`; }), { timeout: 15_000 }).toBe('play 4');
}
const pressPad = async (page: Page, pad: number): Promise<void> => {
  await page.evaluate(i => { (window as unknown as { __pads: number[][] }).__pads[i] = [0]; }, pad);
  await page.waitForTimeout(120);
  await page.evaluate(i => { (window as unknown as { __pads: number[][] }).__pads[i] = []; }, pad);
};

test('@desktop @mobile one person plays with a bot against two bots, and leaves to the set-up screen', async ({ page }) => {
  const errors = collectPageErrors(page);
  await boot(page);
  await expect(page.locator('.tm-place.bot')).toHaveCount(3);
  await kickOff(page);
  expect(await bots(page)).toEqual([true, false, true, true]);
  await page.locator('#menubtn').click();
  await page.locator('#p-main').click();
  await expect(page.locator('#m-team')).toBeVisible();
  expect(await page.evaluate(() => window.__wbDebug!.session().match.blobs.length)).toBe(2);
  expect(errors).toEqual([]);
});

test('@desktop @mobile #3338: plays by the options of the set-up without the moves, and keeps them for the next visit', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player, once: { storage: 'session', key: 'seeded' } });
  await page.goto(`${URL}/play/2v2`);
  await page.locator('#tm-c-diff > *', { hasText: 'Hard' }).click({ timeout: BOOT_TIMEOUT_MS });
  await page.locator('#tm-m-rules-head').click();
  await page.locator('#tm-c-rules > *', { hasText: 'Custom' }).click();
  await page.locator('#tm-cu-points [role=combobox]').click();
  await page.keyboard.press('ArrowUp');   // opens no place for a player while the list is open
  await expect(page.locator('.tm-place.bot')).toHaveCount(3);
  await page.locator('#tm-cu-points [role=option]').first().click();
  await kickOff(page);
  const state = () => page.evaluate(() => { const s = window.__wbDebug!.session(); return { level: s.level, on: s.custom.on, points: s.custom.points, moves: s.match.blobs.some(b => b.mv) }; });
  expect(await state()).toEqual({ level: 2, on: true, points: 5, moves: false });
  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(200);
  expect((await state()).moves).toBe(false);
  await page.keyboard.up('ArrowDown');
  await expect(page.locator('#crouchbtn.show, .crouch-move')).toHaveCount(0);
  await page.goto('about:blank'); await page.goto(`${URL}/play/2v2`);
  await expect(page.locator('#tm-m-rules-sub')).toContainText('5', { timeout: BOOT_TIMEOUT_MS });
  expect(await state()).toMatchObject({ level: 2, on: true, points: 5 });
});

test('@desktop two people play on one side after one press of jump', async ({ page }) => {
  await boot(page);
  await page.keyboard.press('KeyW');
  await expect(place(page, 0)).not.toHaveClass(/bot/);
  await kickOff(page);
  expect(await bots(page)).toEqual([false, false, true, true]);
  const x = () => page.evaluate(() => window.__wbDebug!.session().match.blobs.map(b => b.x));
  const before = await x();
  await page.keyboard.down('KeyA'); await page.keyboard.down('ArrowLeft');
  await expect.poll(async () => { const now = await x(); return now[0]! < before[0]! - 20 && now[2]! < before[2]! - 20; }).toBe(true);
});

test('@desktop two people play on opposite sides after a tap on a place', async ({ page }) => {
  await boot(page);
  await place(page, 1).click();
  await page.locator('#tm-opts .chip', { hasText: 'WASD' }).click();
  await kickOff(page);
  expect(await bots(page)).toEqual([true, false, true, false]);
});

test('@desktop four people join with their jump buttons and all steer their own wobble', async ({ page }) => {
  await boot(page);
  await page.keyboard.press('KeyW');
  await pressPad(page, 0); await expect(page.locator('.tm-place.bot')).toHaveCount(1);
  await pressPad(page, 1); await expect(page.locator('.tm-place.bot')).toHaveCount(0);
  await expect(page.locator('#tm-r-diff')).toBeHidden();
  await kickOff(page);
  expect(await bots(page)).toEqual([false, false, false, false]);
  const y = () => page.evaluate(() => window.__wbDebug!.session().match.blobs.map(b => b.y));
  const ground = await y();
  await page.evaluate(() => { (window as unknown as { __pads: number[][] }).__pads[1] = [0]; });
  await expect.poll(async () => (await y()).map((v, i) => v < ground[i]! - 10), { intervals: [30] }).toEqual([false, true, false, false]);
});

/** What is in the two slots now, with the event the browser sends for it. */
const plug = (page: Page, ids: (string | null)[]): Promise<void> => page.evaluate(now => {
  const w = window as unknown as { __padIds: (string | null)[] }, less = now.filter(Boolean).length < w.__padIds.filter(Boolean).length;
  now.forEach((id, i) => { w.__padIds[i] = id; });
  dispatchEvent(new Event(less ? 'gamepaddisconnected' : 'gamepadconnected'));
}, ids);

test('@desktop a gamepad that is gone before the start gives its place back, and the other one stays with its person', async ({ page }) => {
  await boot(page);
  await pressPad(page, 0); await expect(place(page, 0)).not.toHaveClass(/bot/);
  await pressPad(page, 1); await expect(place(page, 3)).not.toHaveClass(/bot/);
  await plug(page, [null, 'pad 1']);
  await expect(place(page, 0)).toHaveClass(/bot/);
  await expect(place(page, 3)).not.toHaveClass(/bot/);
  await kickOff(page);
  expect(await bots(page)).toEqual([true, false, false, true]);
  const y = () => page.evaluate(() => window.__wbDebug!.session().match.blobs[3]!.y), ground = await y();
  await page.evaluate(() => { (window as unknown as { __pads: number[][] }).__pads[1] = [0]; });
  await expect.poll(async () => await y() < ground - 10, { intervals: [30] }).toBe(true);
});

test('@desktop a gamepad that comes back in another slot during the pause steers its own person again', async ({ page }) => {
  await boot(page);
  await pressPad(page, 0); await expect(place(page, 0)).not.toHaveClass(/bot/);
  await pressPad(page, 1); await expect(place(page, 3)).not.toHaveClass(/bot/);
  await kickOff(page);
  await plug(page, [null, null]);
  await expect(page.locator('#p-resume')).toBeVisible();
  await plug(page, ['pad 1', 'pad 0']);
  await page.locator('#p-resume').click();
  await expect(page.locator('#p-resume')).toBeHidden();
  const y = () => page.evaluate(() => { const b = window.__wbDebug!.session().match.blobs; return [b[0].y, b[3]!.y]; });
  await page.waitForTimeout(150);
  const ground = await y();
  await page.evaluate(() => { (window as unknown as { __pads: number[][] }).__pads[0] = [0]; });
  await expect.poll(async () => (await y()).map((v, i) => v < ground[i]! - 10), { intervals: [30] }).toEqual([false, true]);
});
