import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { openPlay } from './menu-entry';

/**
 * Control remapping in Settings → Input (#838): the real editor, real key capture, the stored settings blob and the
 * keys a match reads. Runs against `pnpm build:test` (`?wbdebug=1` for the blob position in a match).
 */

/** The player preset with WASD as the profile's input, so player 1 plays on the WASD set. */
function wasdPreset(): Record<string, string> {
  const preset = { ...PRESETS.player }, settings = JSON.parse(preset['bv.settings']!);
  settings.inputPreferences = { version: 1, choices: { 'profile:prof0001': ['wasd'] }, recovery: {}, deleted: [] };
  preset['bv.settings'] = JSON.stringify(settings);
  return preset;
}

async function boot(page: Page): Promise<void> {
  // Seed once per tab: sessionStorage survives reloads, so a reload keeps what the UI saved.
  await seedPage(page, { preset: wasdPreset(), clear: true, once: { storage: 'session', key: 'seeded', value: '1' } });
  await page.goto('/dist/index.html?wbdebug=1');
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
}

async function openInput(page: Page): Promise<void> {
  await page.locator('#settings-button').click();
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.locator('#settings-tab-input').click();
  await expect(page.locator('#s-input')).toBeVisible();
  await openPanel(page);
}

/** The bindings panel sits behind a button (#2589): open it. */
async function openPanel(page: Page): Promise<void> {
  const toggle = page.locator('#settings-bindings-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#s-input .bind-editor')).toBeVisible();
}

const editor = (page: Page) => page.locator('#s-input .bind-editor');
const row = (page: Page, action: string) => editor(page).locator(`.bind-row[data-focus-id="row:${action}"]`);
const status = (page: Page) => editor(page).locator('[role=status]');
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings') ?? '{}').bindings as Record<string, Record<string, string | number | null>> | undefined);

/** Starts capture on a row with a real click; the status panel then waits for a key. */
async function capture(page: Page, action: string): Promise<void> {
  await row(page, action).click();
  await expect(row(page, action)).toHaveClass(/capturing/);
  await expect(status(page).locator('[data-focus-id="cancel"]')).toBeVisible();
}

test('rebinding WASD jump to J is saved, survives a reload and jumps in a match @desktop', async ({ page }) => {
  await boot(page);
  await openInput(page);
  // The editor closes the Input tab, after the touch rows (a touch device sees its own rows first).
  const last = await page.evaluate(() => {
    const ed = document.querySelector('#s-input > .bind-editor'), touch = ['r-tj', 'r-ta'].map(id => document.getElementById(id)!);
    return !!ed && ed === ed.parentElement!.lastElementChild && touch.every(r => !!(r.compareDocumentPosition(ed) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(last).toBe(true);
  await expect(row(page, 'jump').locator('.keycap')).toHaveText('W');
  await capture(page, 'jump');
  await page.keyboard.press('KeyJ');
  await expect(row(page, 'jump').locator('.keycap')).toHaveText('J');
  await expect(row(page, 'jump')).not.toHaveClass(/capturing/);
  await expect.poll(async () => (await stored(page))?.wasd.jump).toBe('KeyJ');

  await page.reload();
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
  expect((await stored(page))?.wasd.jump).toBe('KeyJ');
  // The address keeps the Settings route: the reload opens Settings again.
  await expect(page.locator('#m-settings')).toBeVisible();
  await page.locator('#settings-tab-input').click();
  await openPanel(page);
  await expect(row(page, 'jump').locator('.keycap')).toHaveText('J');
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-settings')).toBeHidden();

  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.online.world().phase), { timeout: 20_000 }).toBe('play');
  const ground = await page.evaluate(() => window.__wbDebug!.online.blobY(0));
  // W is no jump key any more (it still aims the reactions).
  await page.keyboard.down('KeyW'); await page.waitForTimeout(250); await page.keyboard.up('KeyW');
  expect(await page.evaluate(() => window.__wbDebug!.online.blobY(0))).toBe(ground);
  await page.keyboard.down('KeyJ');
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.online.blobY(0)), { intervals: [30], timeout: 3000 }).toBeLessThan(ground - 20);
  await page.keyboard.up('KeyJ');
});

test('capture: Esc cancels without closing Settings, keys never move the menu focus @desktop', async ({ page }) => {
  await boot(page);
  await openInput(page);
  await row(page, 'jump').focus();
  await page.keyboard.press('Enter');
  await expect(row(page, 'jump')).toHaveClass(/capturing/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(row(page, 'jump')).not.toHaveClass(/capturing/);
  await expect(row(page, 'jump')).toBeFocused();
  await expect(row(page, 'jump').locator('.keycap')).toHaveText('W');

  // An arrow key during capture is the captured key (the arrow set owns it: a conflict panel), not menu navigation.
  await page.keyboard.press('Enter');
  await expect(row(page, 'jump')).toHaveClass(/capturing/);
  await page.keyboard.press('ArrowDown');
  await expect(status(page).locator('.bind-list li').first()).toBeVisible();
  await expect(row(page, 'jump')).toBeFocused();
  await expect(page.locator('#m-settings')).toBeVisible();
  await status(page).locator('[data-focus-id="cancel"]').click();
  await expect(row(page, 'jump')).toBeFocused();
  // Tab is reserved: the panel says so, and the focus stays on the row (keyboard start: WebKit focuses no clicked button).
  await page.keyboard.press('Enter');
  await expect(row(page, 'jump')).toHaveClass(/capturing/);
  await page.keyboard.press('Tab');
  await expect(status(page).locator('.bind-warn')).toBeVisible();
  await expect(row(page, 'jump')).toBeFocused();
  await status(page).locator('[data-focus-id="cancel"]').click();
  expect((await stored(page))?.wasd.jump ?? 'KeyW').toBe('KeyW');
  // Switching the settings tab ends a capture.
  await capture(page, 'left');
  await page.locator('#settings-tab-general').click();
  await page.locator('#settings-tab-input').click();
  await expect(editor(page).locator('.bind-row.capturing')).toHaveCount(0);
});

test('conflict: Swap applies both keys; Reset all restores the defaults @desktop', async ({ page }) => {
  await boot(page);
  await openInput(page);
  await capture(page, 'left');
  await page.keyboard.press('KeyD');
  await expect(status(page).locator('.bind-list li').first()).toBeVisible();
  await status(page).locator('[data-focus-id="swap"]').click();
  await expect(row(page, 'left').locator('.keycap')).toHaveText('D');
  await expect(row(page, 'right').locator('.keycap')).toHaveText('A');
  await expect.poll(async () => { const b = await stored(page); return [b?.wasd.left, b?.wasd.right]; }).toEqual(['KeyD', 'KeyA']);

  await capture(page, 'jump');
  await page.keyboard.press('KeyJ');
  await expect(row(page, 'jump').locator('.keycap')).toHaveText('J');
  await editor(page).locator('[data-focus-id="reset"]').click();
  await status(page).locator('[data-focus-id="reset-go"]').click();
  await expect(row(page, 'jump').locator('.keycap')).toHaveText('W');
  await expect(row(page, 'left').locator('.keycap')).toHaveText('A');
  await expect.poll(async () => { const b = await stored(page); return [b?.wasd.jump, b?.wasd.left, b?.wasd.right]; }).toEqual(['KeyW', 'KeyA', 'KeyD']);
});

test('the bindings sit behind a button: it states open or closed, keeps focus, ends a step on close, and every Settings opening starts closed @desktop', async ({ page }) => {
  await boot(page);
  await page.locator('#settings-button').click();
  await page.locator('#settings-tab-input').click();
  const toggle = page.locator('#settings-bindings-toggle');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-controls', 'settings-bindings');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#settings-bindings')).toBeHidden();
  // The keyboard opens it (Enter) and the focus stays on the button.
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toBeFocused();
  await expect(row(page, 'jump')).toBeVisible();
  // A capture waits; closing the panel ends it and nothing is bound while it is closed.
  await capture(page, 'jump');
  await toggle.click();   // a mouse click does not focus a button in WebKit: the focus checks use the keyboard
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#settings-bindings')).toBeHidden();
  await page.keyboard.press('KeyJ');
  expect((await stored(page))?.wasd.jump ?? 'KeyW').toBe('KeyW');
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toBeFocused();
  await expect(row(page, 'jump').locator('.keycap')).toHaveText('W');
  await expect(row(page, 'jump')).not.toHaveClass(/capturing/);
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  // Leaving Settings and coming back shows the panel closed again.
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-settings')).toBeHidden();
  await page.locator('#settings-button').click();
  await page.locator('#settings-tab-input').click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#settings-bindings')).toBeHidden();
});

for (const size of [{ width: 320, height: 568 }, { width: 844, height: 390 }]) {
  test(`editor scrolls into reach at ${size.width}x${size.height}, nothing overflows sideways @desktop`, async ({ page }) => {
    await page.setViewportSize(size);
    await boot(page);
    await openInput(page);
    // The card scrolls with its fade; the editor is inside that scrolling area.
    const scroll = () => page.evaluate(() => {
      const ed = document.querySelector('#s-input .bind-editor')!;
      for (let n = ed.parentElement; n; n = n.parentElement) {
        if (n.scrollHeight > n.clientHeight + 1 && getComputedStyle(n).overflowY !== 'visible') return { id: n.id, fade: n.dataset.fade ?? '' };
      }
      return null;
    });
    expect((await scroll())?.id).toBe('m-settings');
    // The fade is placed on the next frame after the tab change.
    await expect.poll(async () => (await scroll())?.fade).toContain('b');
    const last = row(page, 'aimRight');
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    const overflow = () => page.evaluate(() => {
      const card = document.getElementById('m-settings')!;
      return [document.documentElement.scrollWidth - innerWidth, card.scrollWidth - card.clientWidth];
    });
    expect(Math.max(...await overflow())).toBeLessThanOrEqual(0);
    await last.click();
    await expect(status(page).locator('[data-focus-id="cancel"]')).toBeInViewport();
    await page.keyboard.press('KeyA');   // A is WASD left: a conflict with a valid swap
    await expect(status(page).locator('[data-focus-id="swap"]')).toBeInViewport();
    await expect(status(page).locator('[data-focus-id="cancel"]')).toBeInViewport();
    expect(Math.max(...await overflow())).toBeLessThanOrEqual(0);
  });
}
