import { openCase } from './open-case';
import { expect, test, type FrameLocator } from '@playwright/test';
import { LANGS } from '../../src/i18n';
import { pickTab } from '../visual/wardrobe-tabs';

// #2934: the wardrobe has one list with every category once. Only two running seasons open a second row, for the seasons.
// These screens are wider than high, so the list is a column; tests/visual/wardrobe-upright.spec.ts has the row.
const open = (page: Parameters<typeof openCase>[0], id: string, viewport = '844x390', locale = '') =>
  openCase(page, id, { query: `&verify=off&viewport=${viewport}${locale ? `&locale=${locale}` : ''}` });
const selected = (frame: FrameLocator, row: 'inv-cats' | 'inv-subcats') => frame.locator(`#${row} [aria-selected="true"]`);
const CATEGORIES = ['featured', 'seasons', 'sets', 'ball', 'color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];

test('one list holds every category once; each opens its content with no second row', async ({ page }) => {
  const frame = await open(page, 'wardrobe-new');
  // The first opening of a case without an entry tab is the New showcase; the player's own first opening is Colour (unit test).
  await expect(selected(frame, 'inv-cats')).toHaveAttribute('data-chip', 'featured');
  const ids = CATEGORIES.filter(id => id !== 'seasons');   // no season runs here
  expect(await frame.locator('#inv-cats [data-chip]').evaluateAll(chips => chips.map(chip => (chip as HTMLElement).dataset.chip))).toEqual(ids);
  for (const entry of [...ids.slice(1), 'featured']) {
    await frame.locator(`#inv-cats [data-chip="${entry}"]`).click();
    await expect(selected(frame, 'inv-cats')).toHaveAttribute('data-chip', entry);
    await expect(frame.locator('#inv-subcats')).toBeHidden();
    await expect(frame.locator('#inv-grid')).toHaveAttribute('aria-labelledby', `inv-grid-chip-${entry}`);
  }
});

test('both lists are named tab lists with one selected tab; the items take their name from the lower one', async ({ page }) => {
  const frame = await open(page, 'wardrobe-season-overlap');
  await expect(frame.locator('#inv-cats')).toHaveAttribute('aria-orientation', 'vertical');
  for (const row of ['inv-cats', 'inv-subcats']) {
    await expect(frame.locator(`#${row}`)).toHaveAttribute('role', 'tablist');
    await expect(frame.locator(`#${row}`)).toHaveAttribute('aria-label', /\S/);
    await expect(frame.locator(`#${row} [role="tab"][aria-selected="true"]`)).toHaveCount(1);
  }
  const names = await Promise.all(['inv-cats', 'inv-subcats'].map(row => frame.locator(`#${row}`).getAttribute('aria-label')));
  expect(names[0]).not.toBe(names[1]);
  await expect(frame.locator('#inv-grid')).toHaveAttribute('aria-labelledby', 'inv-sub-chip-seasonal:winter');
  await pickTab(frame, 'seasonal:christmas');
  await expect(frame.locator('#inv-grid')).toHaveAttribute('aria-labelledby', 'inv-sub-chip-seasonal:christmas');
});

test('entry points open the right category and season', async ({ page }) => {
  for (const [id, entry, season] of [
    ['wardrobe-new', 'featured', null], ['wardrobe-sets', 'sets', null], ['wardrobe-seasonal', 'seasons', null],
    ['wardrobe-season-overlap', 'seasons', 'seasonal:winter'], ['wardrobe-season-no-sets', 'seasons', null],
  ] as const) {
    const frame = await open(page, id);
    await expect(selected(frame, 'inv-cats'), id).toHaveAttribute('data-chip', entry);
    if (season) await expect(selected(frame, 'inv-subcats'), id).toHaveAttribute('data-chip', season);
    else await expect(frame.locator('#inv-subcats'), id).toBeHidden();
  }
});

test('the keyboard reaches the categories and then the items in visual order', async ({ page }) => {
  const frame = await open(page, 'wardrobe-categories');
  await frame.locator('#inv-cats [data-chip="color"]').focus();
  await page.keyboard.press('Enter');
  await expect(selected(frame, 'inv-cats')).toHaveAttribute('data-chip', 'color');
  await page.keyboard.press('ArrowDown');
  await expect(frame.locator('#inv-cats [data-chip="hair"]')).toBeFocused();
  await expect(selected(frame, 'inv-cats')).toHaveAttribute('data-chip', 'hair');
  // The list is one tab stop: Tab goes on to the items.
  await page.keyboard.press('Tab');
  await expect(frame.locator('#inv-grid :focus')).toHaveCount(1);
});

// Every button shows its name on one line, whole and inside its frame, whether it is chosen or not.
for (const lang of LANGS) test(`every category in the column shows its whole name in ${lang}`, async ({ page }) => {
  for (const [width, height] of [[1280, 800], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await openCase(page, 'wardrobe-seasonal', { frame: true, query: `&verify=off&locale=${lang}` });
    await page.evaluate(() => document.fonts.ready);
    for (const entry of CATEGORIES) {
      await page.locator(`#inv-cats [data-chip="${entry}"]`).click();
      await expect(page.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', entry);
      const facts = await page.locator('#inv-cats').evaluate(nav => {
        const chips = [...nav.querySelectorAll<HTMLElement>('[data-chip]')], rects = chips.map(chip => chip.getBoundingClientRect());
        const strip = nav.getBoundingClientRect(), on = nav.querySelector('[aria-selected="true"]')!.getBoundingClientRect();
        return {
          ids: chips.map(chip => chip.dataset.chip),
          cut: chips.filter((chip, i) => {
            const range = document.createRange(); range.selectNodeContents(chip.lastChild!);   // the name after the icon
            const t = range.getBoundingClientRect(), b = rects[i]!;
            return !t.width || range.getClientRects().length > 1 || t.left < b.left + 2 || t.right > b.right - 2 || t.top < b.top || t.bottom > b.bottom || parseFloat(getComputedStyle(chip).fontSize) < 11;
          }).map(chip => chip.textContent),
          chosenWhole: on.top >= strip.top - 0.5 && on.bottom <= strip.bottom + 0.5,
          gap: Math.min(...rects.slice(1).map((r, i) => r.top - rects[i]!.bottom)), smallest: Math.min(...rects.flatMap(r => [r.width, r.height])),
        };
      });
      const label = `${entry} at ${width}x${height} in ${lang}`;
      expect(facts.ids, label).toEqual(CATEGORIES);
      expect(facts.cut, `${label}: cut names`).toEqual([]);
      expect(facts.chosenWhole, `${label}: the chosen button is whole`).toBe(true);
      expect(facts.gap, `${label}: the buttons keep their 4px gap`).toBeGreaterThanOrEqual(3.5);
      expect(facts.smallest, `${label}: every button is a 44px target`).toBeGreaterThanOrEqual(43.5);
    }
  }
});

// The column is a scroll container, so a low panel could shrink its buttons to nothing or leave the chosen one outside.
test('a low side panel keeps the full height of the buttons and shows the chosen one', async ({ page }) => {
  for (const [width, height] of [[568, 320], [667, 375]] as const) {
    await page.setViewportSize({ width, height });
    await openCase(page, 'wardrobe-categories', { frame: true, query: '&verify=off' });
    for (const entry of ['featured', 'eyes', 'body']) {
      await pickTab(page, entry);
      const [strip, chip] = await page.locator('#inv-cats').evaluate(el => [el.getBoundingClientRect(), el.querySelector('[aria-selected="true"]')!.getBoundingClientRect()].map(r => ({ top: r.top, bottom: r.bottom })));
      const label = `${entry} at ${width}x${height}`;
      expect(chip!.bottom - chip!.top, label).toBeGreaterThanOrEqual(43.5);
      expect(chip!.top >= strip!.top - 0.5 && chip!.bottom <= strip!.bottom + 0.5, label).toBe(true);
    }
  }
});

test('the icon of the chosen category keeps its ink: the drawing shows on the selected fill', async ({ page }) => {
  const frame = await open(page, 'wardrobe-season-overlap', '568x320', 'en');
  for (const chip of ['sets', 'featured']) {   // the categories that always show a drawing, never the worn item or the ball of a season (#3137)
    await frame.locator(`#inv-cats [data-chip="${chip}"]`).click();
    const icon = frame.locator('#inv-cats [aria-selected="true"] .ci');
    await expect(icon.locator('svg'), chip).toHaveCount(1);
    expect(await icon.evaluate(el => getComputedStyle(el).color), `${chip}: white ink on the selected fill would blank the drawing`).not.toBe('rgb(255, 255, 255)');
  }
});
