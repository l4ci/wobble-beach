import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

/** #3067: the player search over the friends list. */
const LOCALES = ['en', 'de', 'es', 'fr', 'it', 'pl', 'tr', 'da'];
const field = (page: Page) => page.locator('#fr-search-text');
const open = async (page: Page, state: string, [width, height]: readonly [number, number] = [390, 844], locale = 'en') => {
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'friends', state, 'noon', { locale });
};

for (const size of [[390, 844], [320, 568], [1280, 800]] as const) test(`3067 found players: name, level and action are whole and apart in all languages (${size.join('x')})`, async ({ page }) => {
  for (const locale of LOCALES) {
    await open(page, 'search-results', size, locale);
    const rows = await page.locator('#fr-list .fr-row').evaluateAll(items => items.map(row => {
      const box = (s: string) => { const r = row.querySelector(s)!.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
      const act = row.querySelector<HTMLElement>('.fr-act > *')!, r = row.getBoundingClientRect();
      return { right: r.right, name: box('.lb-name'), level: box('.fr-level'), act: box('.fr-act > *'), over: act.scrollWidth - act.clientWidth };
    }));
    expect(rows).toHaveLength(5);
    for (const r of rows) {
      expect(r.act.right, locale).toBeLessThanOrEqual(r.right + 0.5);
      expect(r.over, locale).toBeLessThanOrEqual(0);
      expect(r.name.right - r.name.left, `${locale}: room for the name`).toBeGreaterThan(40);
      const apart = (a: typeof r.name, b: typeof r.name) => a.right <= b.left + 0.5 || a.bottom <= b.top + 0.5 || b.right <= a.left + 0.5 || b.bottom <= a.top + 0.5;
      expect(apart(r.name, r.act) && apart(r.level, r.act) && apart(r.name, r.level), locale).toBe(true);
    }
    // The placeholder fits beside the loupe and the X.
    await page.locator('#fr-search-clear').click();
    expect(await field(page).evaluate((el: HTMLInputElement) => { const c = document.createElement('canvas').getContext('2d')!; const s = getComputedStyle(el); c.font = s.font; return el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - c.measureText(el.placeholder).width; }), `${locale}: placeholder`).toBeGreaterThanOrEqual(0);
  }
});

test('3067 Escape and the X empty the field, bring the list back and keep the focus in the field', async ({ page }) => {
  await open(page, 'search-results');
  await field(page).focus();
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();
  await expect(page.locator('#fr-list [data-act="menu"]')).toHaveCount(3);
  await open(page, 'search-none');
  await page.locator('#fr-search-clear').click();
  await expect(field(page)).toBeFocused();
  await expect(page.locator('#fr-search-clear')).toBeHidden();
  await expect(page.locator('#fr-list [data-act="menu"]')).toHaveCount(3);
});

test('3067 Add friend turns into Request sent and keeps the focus; a second press does nothing', async ({ page }) => {
  await open(page, 'search-results');
  const add = page.locator('#fr-find-MalikPublicId000000001');
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(add).toHaveText('Request sent');
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  await expect(add).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(add).toHaveText('Request sent');
});

test('3067 the pad reaches the field and the found players, and its Back empties the search before it leaves', async ({ page }) => {
  await open(page, 'search-results');
  const pad = (action: string) => page.evaluate(async act => {
    const keys = '/src/ui/keyboard-nav.ts', routes = '/src/ui/router.ts';
    const { createMenuKeyboard } = await import(/* @vite-ignore */ keys) as typeof import('../../src/ui/keyboard-nav');
    const { ScreenRouter } = await import(/* @vite-ignore */ routes) as typeof import('../../src/ui/router');
    const router = new ScreenRouter(); router.register({ id: 'm-friends', group: 'menu' }, document.getElementById('m-friends')!);
    createMenuKeyboard(document.getElementById('menu')!, router).menuAction(act as 'down');
  }, action);
  await page.locator('#fr-tab-friends').focus();
  await pad('down');
  await expect(field(page)).toBeFocused();
  await pad('down');
  expect(await page.evaluate(() => !!document.activeElement?.closest('#fr-list'))).toBe(true);
  await pad('back');
  await expect(field(page)).toHaveValue('');
  await expect(page.locator('#fr-list [data-act="menu"]')).toHaveCount(3);
});
