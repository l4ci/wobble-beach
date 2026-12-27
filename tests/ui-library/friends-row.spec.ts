import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

/** #2987: one line per friend with an icon and three dots, and the small menu behind the dots. */
const LOCALES = ['en', 'de', 'es', 'fr', 'it', 'pl', 'tr', 'da'];
const PHONES = [[390, 844], [320, 568]] as const, SCREENS = [...PHONES, [844, 390], [1280, 800]] as const;
const dots = (page: Page) => page.locator('#fr-list [data-act="menu"]');
const menu = (page: Page) => page.locator('#m-friends .popup-menu:not([hidden])');
const pad = (page: Page, action: string) => page.evaluate(async act => {
  const keys = '/src/ui/keyboard-nav.ts', routes = '/src/ui/router.ts';
  const { createMenuKeyboard } = await import(/* @vite-ignore */ keys) as typeof import('../../src/ui/keyboard-nav');
  const { ScreenRouter } = await import(/* @vite-ignore */ routes) as typeof import('../../src/ui/router');
  const router = new ScreenRouter(); router.register({ id: 'm-friends', group: 'menu' }, document.getElementById('m-friends')!);
  createMenuKeyboard(document.getElementById('menu')!, router).menuAction(act as 'down');
}, action);
async function openLong(page: Page, [width, height]: readonly [number, number], locale = 'en'): Promise<void> {
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'friends', 'friends-long', 'noon', { locale });
}
type Box = { x: number; y: number; width: number; height: number };
const meet = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const size of PHONES) test(`2987 each friend stands in one line in all languages (${size.join('x')})`, async ({ page }) => {
  for (const locale of LOCALES) {
    await openLong(page, size, locale);
    const rows = await page.locator('#fr-list .fr-row').evaluateAll(items => items.map(row => {
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      return { row: box(row), parts: [...row.children].map(box), name: box(row.querySelector('.lb-name')!), line: parseFloat(getComputedStyle(row.querySelector('.lb-name')!).lineHeight), buttons: [...row.querySelectorAll('button')].map(box),
        cut: [...row.querySelectorAll('.fr-level, .fr-score')].some(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') };
    }));
    expect(rows).toHaveLength(12);
    for (const { row, parts, name, line, buttons, cut } of rows) {
      expect(row.height, locale).toBeLessThan(60);
      expect(name.width, locale).toBeGreaterThan(40); expect(name.height, locale).toBeLessThan(line * 1.5); expect(cut, locale).toBe(false);
      parts.forEach((part, i) => { if (i) expect(part.left, `${locale}: part ${i} is right of the one before`).toBeGreaterThanOrEqual(parts[i - 1]!.right - 0.5); });
      expect(parts.at(-1)!.right, locale).toBeLessThanOrEqual(row.right + 0.5);
      expect(buttons).toHaveLength(2);
      for (const b of buttons) { expect(b.width).toBeGreaterThanOrEqual(44); expect(b.height).toBeGreaterThanOrEqual(44); }
      expect(buttons[1]!.left).toBeGreaterThanOrEqual(buttons[0]!.right);
    }
  }
});

for (const size of SCREENS) test(`2987 the menu stays on the screen and Really remove is never under its entry (${size.join('x')})`, async ({ page }) => {
  for (const at of ['first', 'last'] as const) {
    await openLong(page, size, 'de');
    await dots(page)[at]().click();
    const box = (await menu(page).locator('.popup-menu-list').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(size[0]);
    expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(size[1]);
    expect(meet(box, (await dots(page)[at]().boundingBox())!)).toBe(false);
    const entry = page.locator('[data-entry="remove"]'), place = (await entry.boundingBox())!;
    await entry.click();
    const go = page.locator('[data-act="remove-go"]');
    await expect(go).toBeInViewport({ ratio: 1 });
    expect(meet(place, (await go.boundingBox())!), 'a double tap').toBe(false);
    await expect(page.locator('[data-act="remove-cancel"]')).toBeFocused();
  }
});

test('2987 the menu holds Visit profile, then Remove friend; a tap outside, Escape, Back and a second tap close it', async ({ page }) => {
  await openLong(page, [390, 844]);
  const first = dots(page).first(), second = dots(page).nth(1);
  const close: Record<string, () => Promise<void>> = {
    outside: () => page.mouse.click(8, 400), Escape: () => page.keyboard.press('Escape'), Back: () => pad(page, 'back'),
    again: async () => { const b = (await first.boundingBox())!; await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); },
  };
  for (const [way, run] of Object.entries(close)) {
    await first.click();
    await expect(menu(page), way).toBeVisible(); await expect(first).toHaveAttribute('aria-expanded', 'true');
    await expect(menu(page).locator('a, button')).toHaveText(['Visit profile', 'Remove friend']);
    await expect(menu(page).locator('a')).toHaveAttribute('href', (await page.locator('#fr-list a.lb-name').first().getAttribute('href'))!);
    await run();
    await expect(menu(page), way).toHaveCount(0); await expect(first, way).toBeFocused(); await expect(first).toHaveAttribute('aria-expanded', 'false');
  }
  await first.click(); await page.keyboard.press('Escape'); await second.click();
  await expect(menu(page)).toHaveCount(1); await expect(second).toHaveAttribute('aria-expanded', 'true'); await expect(first).toHaveAttribute('aria-expanded', 'false');
});

test('2987 the pad reaches the icon, the dots and both entries, and only the entries while the menu is open', async ({ page }) => {
  await openLong(page, [1280, 800]);
  await page.locator('#fr-list a.lb-name').first().focus();
  await pad(page, 'right'); await expect(page.locator('#fr-list [data-act="challenge"]').first()).toBeFocused();
  await pad(page, 'right'); await expect(dots(page).first()).toBeFocused();
  await pad(page, 'confirm'); await expect(menu(page).locator('a')).toBeFocused();
  await pad(page, 'down'); await expect(page.locator('[data-entry="remove"]')).toBeFocused();
  await pad(page, 'down'); await expect(page.locator('[data-entry="remove"]')).toBeFocused();
  await pad(page, 'confirm'); await expect(page.locator('[data-act="remove-cancel"]')).toBeFocused();
  await pad(page, 'confirm'); await expect(dots(page).first()).toBeFocused();
});

test('2987 a mouse shows the name of each icon button, a grey one too', async ({ page }) => {
  await openLong(page, [1280, 800]);
  const tip = page.locator('.icon-tooltip:not([hidden])');
  for (const [selector, name] of [['[data-act="challenge"]:enabled', 'Challenge'], ['[data-act="watch"]', 'Watch'], ['[data-act="challenge"]:disabled', 'Challenge'], ['[data-act="menu"]', 'More']] as const) {
    await page.mouse.move(5, 5); await expect(tip).toHaveCount(0);
    const b = (await page.locator(`#fr-list ${selector}`).first().boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await expect(tip).toHaveText(name);
  }
});
