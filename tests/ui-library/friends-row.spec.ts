import { expect, test, type Page } from '../support/test';
import { openVerifiedFrame } from './verified-frame';

/** #2987: a friend's main action with a coloured icon and its text, three dots, and the small menu behind the dots. */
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
const inside = (a: Box, b: Box): boolean => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;
const meet = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const size of SCREENS) test(`2987 name, score, level and the text of each button are whole and apart in all languages (${size.join('x')})`, async ({ page }) => {
  for (const locale of LOCALES) {
    await openLong(page, size, locale);
    const rows = await page.locator('#fr-list .fr-row').evaluateAll(items => items.map(row => {
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      const text = (el: Element) => { const range = document.createRange(); range.selectNodeContents(el); const r = range.getBoundingClientRect(); return { ...box(el), lines: range.getClientRects().length, over: r.width - el.getBoundingClientRect().width, what: el.textContent }; };
      const name = row.querySelector('.lb-name')!, main = row.querySelector('.fr-main');
      return { row: box(row), name: box(name), dots: box(row.querySelector('.fr-dots')!), texts: [...row.querySelectorAll('.fr-score, .fr-level')].map(text),
        main: main && { ...box(main), icon: box(main.querySelector('svg')!), label: text(main.querySelector('span')!), size: parseFloat(getComputedStyle(main).fontSize) } };
    }));
    expect(rows).toHaveLength(12);
    expect(rows.map(r => !!r.main), 'an offline friend has only the dots').toEqual(rows.map((_, i) => i < 3));
    for (const { row, name, dots: more, texts, main } of rows) {
      const parts: Box[] = [name, ...texts, more, ...(main ? [main] : [])];
      parts.forEach((a, i) => { expect(inside(a, row), `${locale}: part ${i} in its row`).toBe(true); parts.slice(i + 1).forEach((b, k) => expect(meet(a, b), `${locale}: parts ${i} and ${i + k + 1}`).toBe(false)); });
      for (const x of [...texts, ...(main ? [main.label] : [])]) { expect(x.lines, `${locale}: ${x.what}`).toBe(1); expect(x.over, `${locale}: ${x.what}`).toBeLessThan(0.5); }
      expect(name.width, locale).toBeGreaterThan(60);
      expect(Math.min(more.width, more.height), locale).toBeGreaterThanOrEqual(40);
      // One line per friend, but for the main action on the narrowest phones.
      expect(row.height, locale).toBeLessThan(size[0] <= 360 && main ? 106 : 64);
      if (!main) continue;
      expect(main.height, locale).toBeGreaterThanOrEqual(40); expect(main.size).toBeGreaterThanOrEqual(14);
      expect(inside(main.label, main), locale).toBe(true); expect(inside(main.icon, main), locale).toBe(true);
      expect(main.icon.x + main.icon.width, 'the icon is left of the text').toBeLessThanOrEqual(main.label.x);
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

test('2987 the pad reaches the main action, the dots and both entries, and only the entries while the menu is open', async ({ page }) => {
  await openLong(page, [1280, 800]);
  await page.locator('#fr-list a.lb-name').first().focus();
  await pad(page, 'right'); await expect(page.locator('#fr-list [data-act="challenge"]').first()).toBeFocused();
  await pad(page, 'right'); await expect(dots(page).first()).toBeFocused();
  await pad(page, 'right'); await expect(dots(page).first(), 'the row ends here').toBeFocused();
  await pad(page, 'confirm'); await expect(menu(page).locator('a')).toBeFocused();
  await pad(page, 'down'); await expect(page.locator('[data-entry="remove"]')).toBeFocused();
  await pad(page, 'down'); await expect(page.locator('[data-entry="remove"]')).toBeFocused();
  await pad(page, 'confirm'); await expect(page.locator('[data-act="remove-cancel"]')).toBeFocused();
  await pad(page, 'confirm'); await expect(dots(page).first()).toBeFocused();
});

test('2987 a mouse shows the name of the dots; a button with its text has no hint', async ({ page }) => {
  await openLong(page, [1280, 800]);
  const tip = page.locator('.icon-tooltip:not([hidden])');
  await dots(page).first().hover(); await expect(tip).toHaveText('More');
  await page.locator('#fr-list [data-act="challenge"]').first().hover(); await expect(tip).toHaveCount(0);
});

test.describe('3250 a request on a phone', () => {
  test.use({ hasTouch: true });
  for (const width of [320, 360, 393, 430]) test(`3250 a received and a sent request show the name in all languages (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const locale of LOCALES) {
      await openVerifiedFrame(page, 'friends', 'requests', 'noon', { locale });
      const rows = await page.locator('#fr-list .fr-row').evaluateAll(items => items.map(row => {
        const name = row.querySelector<HTMLElement>('.lb-name')!;
        // Ten characters and the ellipsis must fit without being cut again.
        name.textContent = 'Wellenreit…';
        const box = row.getBoundingClientRect();
        const buttons = [...row.querySelectorAll<HTMLElement>('.fr-btn')].map(button => {
          button.scrollIntoView({ block: 'center' });
          const b = button.getBoundingClientRect(), r = row.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
          return { inside: b.left >= r.left - 0.5 && b.right <= r.right + 0.5 && b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5,
            touch: [[x, y - 21.5], [x, y + 21.5], [x - 21.5, y], [x + 21.5, y]].every(([px, py]) => document.elementFromPoint(px, py) === button) };
        });
        return { width: box.width, cut: name.scrollWidth - name.clientWidth, name: name.clientWidth, buttons };
      }));
      expect(rows, locale).toHaveLength(4);
      for (const { cut, name, buttons } of rows) {
        expect(name, locale).toBeGreaterThan(0);
        expect(cut, `${locale}: ten characters of the name`).toBeLessThanOrEqual(0);
        for (const button of buttons) expect(button, locale).toEqual({ inside: true, touch: true });
      }
    }
  });
});
