import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';
import type { StateVerification } from '../../tools/ui-library/types';

// The binding editor in the library (#838): every state renders in both languages, never scrolls sideways on a
// 320x568 phone, and keeps Cancel and Swap on screen on an 844x390 landscape phone. Chromium only: layout facts.
const STATES = ['default', 'arrows', 'pad-connected', 'pad-disconnected', 'pad-nonstandard', 'capture-key', 'capture-pad', 'conflict', 'conflict-multi', 'reserved', 'reset-confirm', 'not-saved', 'keyboard-focus', 'pad-focus'] as const;
const LOCALES = ['de', 'en'] as const;
const VIEWPORTS = [['1280x800', 1280, 800], ['320x568', 320, 568], ['844x390', 844, 390]] as const;
/** States whose panel holds a button the player must reach (Cancel, Swap, Retry, Reset). */
const PANEL_BUTTONS: Record<string, string[]> = {
  'capture-key': ['cancel'], 'capture-pad': ['cancel'], conflict: ['swap', 'cancel'], 'conflict-multi': ['cancel'], reserved: ['cancel'], 'reset-confirm': ['reset-go', 'cancel'], 'not-saved': ['retry'],
};

async function open(page: Page, state: string, locale: string, [, width, height]: readonly [string, number, number], verify = true): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => window.addEventListener('message', event => {
    if (event.source === window && event.data?.channel === 'wb-ui-library' && event.data.type === 'rendered') Reflect.set(window, '__rendered', event.data);
  }));
  await navigateCase(page, 'settings-input-bindings', { frame: true, query: `&state=${state}&locale=${locale}&sheet=white&verify=${verify ? 'on' : 'off'}` });
  if (verify) {
    const results = await page.evaluate(() => Reflect.get(window, '__rendered').verification as StateVerification[]);
    expect(results).toEqual([{ state, status: 'pass', failures: [] }]);
  }
}

test.describe.configure({ mode: 'parallel' });
test.skip(({ browserName }) => browserName !== 'chromium');

for (const state of STATES) for (const locale of LOCALES) {
  test(`${state} renders in ${locale}, fits 320x568 and keeps its buttons in reach at 844x390`, async ({ page }) => {
    await open(page, state, locale, VIEWPORTS[0]);
    await expect(page.locator(`[data-state="${state}"] .bind-editor`)).toBeVisible();
    await open(page, state, locale, VIEWPORTS[1], false);
    const overflow = await page.evaluate(() => {
      const wide = [...document.querySelectorAll<HTMLElement>('.bind-editor, .bind-editor *')].filter(el => el.getBoundingClientRect().width && el.getBoundingClientRect().right > innerWidth + 0.5);
      return { scrollWidth: document.documentElement.scrollWidth, innerWidth, wide: wide.map(el => el.className || el.tagName) };
    });
    expect(overflow.scrollWidth, 'document must not scroll sideways').toBeLessThanOrEqual(overflow.innerWidth);
    expect(overflow.wide).toEqual([]);
    await open(page, state, locale, VIEWPORTS[2], false);
    for (const id of PANEL_BUTTONS[state] ?? []) {
      const button = page.locator(`[data-state="${state}"] [data-focus-id="${id}"]`);
      await expect(button).toBeVisible();
      const box = (await button.boundingBox())!;
      expect(box.x, `${id} left edge`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${id} right edge`).toBeLessThanOrEqual(844);
      expect(box.y + box.height, `${id} must be on the first 390 px screen`).toBeLessThanOrEqual(390);
    }
  });
}

// The other six catalogues must fit a 390 px phone too: longest panel texts and action names wrap, never push sideways.
for (const locale of ['es', 'it', 'pl', 'fr', 'tr', 'da']) {
  test(`every state fits a 390 px phone in ${locale}`, async ({ page }) => {
    for (const state of STATES) {
      await open(page, state, locale, ['390x844', 390, 844], false);
      const wide = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth, width: innerWidth,
        out: [...document.querySelectorAll<HTMLElement>('.bind-editor, .bind-editor *')].filter(el => el.getBoundingClientRect().width && el.getBoundingClientRect().right > innerWidth + 0.5).map(el => el.className || el.tagName),
      }));
      expect(wide.scroll, `${state} scroll width`).toBeLessThanOrEqual(wide.width);
      expect(wide.out, `${state} overflowing elements`).toEqual([]);
    }
  });
}

test('a row starts capture, Cancel returns focus to it, and the Gamepad tab shows pad buttons', async ({ page }) => {
  await open(page, 'default', 'en', VIEWPORTS[0], false);
  const cell = page.locator('[data-state="default"]');
  await cell.locator('[data-focus-id="row:left"]').click();
  await expect(cell.locator('[role=status]')).toContainText('Press a key');
  await cell.locator('[data-focus-id="cancel"]').click();
  await expect(cell.locator('[role=status]')).toBeEmpty();
  await expect(cell.locator('[data-focus-id="row:left"]')).toBeFocused();
  await cell.getByRole('tab', { name: 'Gamepad' }).click();
  await expect(cell.locator('[data-focus-id="row:jump"] .keycap')).toHaveText('A');
});

// Each cell runs the production owner (#2268); its capture listens on its own cell, never the whole frame.
test('keys keep working beside the capturing cells: Tab moves focus, Escape cancels only its own cell', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await navigateCase(page, 'settings-input-bindings', { frame: true, query: '&locale=en&verify=off' });
  const cell = (state: string) => page.locator(`[data-state="${state}"]`);
  await expect(cell('capture-key').locator('[role=status]')).toContainText('Press a key');
  await expect(cell('capture-pad').locator('[role=status]')).toContainText('Press a button');
  await cell('keyboard-focus').locator('[data-focus-id="row:jump"]').focus();
  await page.keyboard.press('Tab');
  await expect(cell('keyboard-focus').locator('[data-focus-id="row:jump2"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cell('keyboard-focus').locator('[role=status]')).toContainText('Press a key');
  await page.keyboard.press('Escape');
  await expect(cell('keyboard-focus').locator('[role=status]')).toBeEmpty();
  await expect(cell('capture-key').locator('[role=status]')).toContainText('Press a key');
  await expect(cell('capture-pad').locator('[role=status]')).toContainText('Press a button');
  await expect(cell('capture-key').locator('.bind-warn')).toHaveCount(0);
});

test('Swap in the conflict state applies the previewed result', async ({ page }) => {
  await open(page, 'conflict', 'en', VIEWPORTS[0], false);
  const cell = page.locator('[data-state="conflict"]');
  await expect(cell.locator('[role=status] .bind-list').nth(1)).toContainText('WASD · Left: A → D');
  await cell.locator('[data-focus-id="swap"]').click();
  await expect(cell.locator('[role=status]')).toBeEmpty();
  await expect(cell.locator('[data-focus-id="row:left"] .keycap')).toHaveText('D');
  await expect(cell.locator('[data-focus-id="row:right"] .keycap')).toHaveText('A');
});

test('Reset after a Swap brings the default keys back', async ({ page }) => {
  await open(page, 'conflict', 'en', VIEWPORTS[0], false);
  const cell = page.locator('[data-state="conflict"]');
  await cell.locator('[data-focus-id="swap"]').click();
  await expect(cell.locator('[data-focus-id="row:left"] .keycap')).toHaveText('D');
  await cell.locator('[data-focus-id="reset"]').click();
  await expect(cell.locator('[data-focus-id="reset-go"]')).toBeVisible();
  await cell.locator('[data-focus-id="reset-go"]').click();
  await expect(cell.locator('[role=status]')).toBeEmpty();
  await expect(cell.locator('[data-focus-id="row:left"] .keycap')).toHaveText('A');
  await expect(cell.locator('[data-focus-id="row:right"] .keycap')).toHaveText('D');
});

test('Settings → Input holds the real editor: a key binds, Escape cancels and keeps Settings open, no pad locks the Gamepad set', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => window.addEventListener('message', event => {
    if (event.source === window && event.data?.channel === 'wb-ui-library' && event.data.type === 'rendered') Reflect.set(window, '__rendered', event.data);
  }));
  await navigateCase(page, 'settings-default', { frame: true, query: '&state=tab-input-bindings&locale=en&sheet=white&verify=on' });
  const results = await page.evaluate(() => Reflect.get(window, '__rendered').verification as StateVerification[]);
  expect(results).toEqual([{ state: 'tab-input-bindings', status: 'pass', failures: [] }]);
  const editor = page.locator('#s-input #settings-bindings');
  await expect(page.locator('#s-input > #r-ta ~ #settings-bindings:last-child')).toHaveCount(1);   // after the touch rows
  await page.keyboard.press('KeyJ');
  await expect(editor.locator('[data-focus-id="row:jump"] .keycap')).toHaveText('J');
  await expect(editor.locator('[role=status]')).toBeEmpty();
  await editor.locator('[data-focus-id="row:left"]').click();
  await expect(editor.locator('[role=status]')).toContainText('Press a key');
  await page.keyboard.press('Escape');
  await expect(editor.locator('[role=status]')).toBeEmpty();
  await expect(page.locator('#m-settings')).toBeVisible();
  await editor.getByRole('tab', { name: 'Gamepad' }).click();
  await expect(editor.locator('.bind-row:disabled')).toHaveCount(9);
});
