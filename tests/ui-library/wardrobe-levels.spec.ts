import { openCase } from './open-case';
import { expect, test, type FrameLocator } from '@playwright/test';
import { LANGS } from '../../src/i18n';

// #2608: the wardrobe has two chip rows. Level 1: New, Seasons (while one runs), Sets, Ball, Wobble. Wobble opens a second row.
// Upright (#2934) one row holds every category (wardrobe-upright case, tests/visual/wardrobe-upright.spec.ts), so these phones are held sideways.
const open = (page: Parameters<typeof openCase>[0], id: string, viewport = '844x390', locale = '') =>
  openCase(page, id, { query: `&verify=off&viewport=${viewport}${locale ? `&locale=${locale}` : ''}` });
const selected = (frame: FrameLocator, row: 'inv-cats' | 'inv-subcats') => frame.locator(`#${row} [aria-selected="true"]`);

test('Wobble opens the second row; New, Sets and Ball show their content with no second row', async ({ page }) => {
  const frame = await open(page, 'wardrobe-new');
  // The first opening of a case without an entry tab is the New showcase; the player's own first opening is Wobble (unit test).
  await expect(selected(frame, 'inv-cats')).toHaveAttribute('data-chip', 'featured');
  await expect(frame.locator('#inv-subcats')).toBeHidden();
  for (const entry of ['sets', 'ball', 'featured']) {
    await frame.locator(`#inv-cats [data-chip="${entry}"]`).click();
    await expect(selected(frame, 'inv-cats')).toHaveAttribute('data-chip', entry);
    await expect(frame.locator('#inv-subcats')).toBeHidden();
    await expect(frame.locator('#inv-grid')).toHaveAttribute('aria-labelledby', `inv-grid-chip-${entry}`);
  }
  await frame.locator('#inv-cats [data-chip="wobble"]').click();
  await expect(selected(frame, 'inv-cats')).toHaveAttribute('data-chip', 'wobble');
  await expect(selected(frame, 'inv-subcats')).toHaveAttribute('data-chip', 'color');
  await expect(frame.locator('#inv-subcats')).toBeVisible();
  await expect(frame.locator('#inv-grid')).toHaveAttribute('aria-labelledby', 'inv-sub-chip-color');
  // Both rows are tab lists with one selected tab each, named for a screen reader.
  for (const row of ['inv-cats', 'inv-subcats']) {
    await expect(frame.locator(`#${row}`)).toHaveAttribute('role', 'tablist');
    await expect(frame.locator(`#${row}`)).toHaveAttribute('aria-label', /\S/);
    await expect(frame.locator(`#${row} [role="tab"][aria-selected="true"]`)).toHaveCount(1);
  }
  const names = await Promise.all(['inv-cats', 'inv-subcats'].map(row => frame.locator(`#${row}`).getAttribute('aria-label')));
  expect(names[0]).not.toBe(names[1]);
});

test('each entry remembers its own last tab', async ({ page }) => {
  const frame = await open(page, 'wardrobe-new');
  await frame.locator('#inv-cats [data-chip="wobble"]').click();
  await frame.locator('#inv-subcats [data-chip="hair"]').click();
  await frame.locator('#inv-cats [data-chip="ball"]').click();
  await frame.locator('#inv-cats [data-chip="wobble"]').click();
  await expect(selected(frame, 'inv-subcats')).toHaveAttribute('data-chip', 'hair');
});

test('entry points open the right level 1 entry and second row tab', async ({ page }) => {
  for (const [id, entry, second] of [
    ['wardrobe-new', 'featured', null], ['wardrobe-sets', 'sets', null], ['wardrobe-seasonal', 'seasons', null],
    ['wardrobe-season-overlap', 'seasons', 'seasonal:winter'], ['wardrobe-season-no-sets', 'seasons', null],
  ] as const) {
    const frame = await open(page, id);
    await expect(selected(frame, 'inv-cats'), id).toHaveAttribute('data-chip', entry);
    if (second) await expect(selected(frame, 'inv-subcats'), id).toHaveAttribute('data-chip', second);
    else await expect(frame.locator('#inv-subcats'), id).toBeHidden();
  }
});

test('a second row tab of Wobble is reached by keyboard in visual order', async ({ page }) => {
  const frame = await open(page, 'wardrobe-categories');
  await frame.locator('#inv-cats [data-chip="wobble"]').focus();
  await page.keyboard.press('Enter');
  await expect(frame.locator('#inv-subcats')).toBeVisible();
  // Tab walks level 1's selected tab, then the second row's selected tab, then the grid.
  await page.keyboard.press('Tab');
  await expect(frame.locator('#inv-subcats [data-chip="color"]')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(frame.locator('#inv-subcats [data-chip="hair"]')).toBeFocused();
  await expect(selected(frame, 'inv-subcats')).toHaveAttribute('data-chip', 'hair');
});

// AC-4: in the side panel of a phone level 1 fits without scrolling and no chip overlaps another, in every language. Seasons shows, so five chips.
for (const lang of LANGS) test(`844x390: level 1 fits without scrolling in ${lang}`, async ({ page }) => {
  const frame = await open(page, 'wardrobe-seasonal', '844x390', lang);
  const facts = await frame.locator('#inv-cats').evaluate(row => {
    const chips = [...row.querySelectorAll<HTMLElement>('[data-chip]')];
    const rects = chips.map(chip => chip.getBoundingClientRect()), box = row.getBoundingClientRect();
    return {
      ids: chips.map(chip => chip.dataset.chip), need: row.scrollWidth, have: row.clientWidth,
      overlap: rects.some((r, i) => i > 0 && r.left < rects[i - 1]!.right - 0.5),
      clipped: chips.some(chip => chip.scrollWidth > chip.clientWidth + 0.5),
      outside: rects.some(r => r.left < box.left - 0.5 || r.right > box.right + 0.5),
      width: Math.round(rects[rects.length - 1]!.right - rects[0]!.left),
      icons: row.classList.contains('icons'),
      // On a narrow phone only the selected chip draws its name; each other chip still has it for a screen reader and as a tooltip (#2813).
      named: chips.filter(chip => chip.getAttribute('aria-selected') !== 'true').every(chip => !!chip.title && chip.title === chip.textContent!.trim() && chip.getAttribute('aria-label') === chip.title),
      // The tap area reaches half the gap past each side of a chip.
      gap: Math.min(...rects.slice(1).map((r, i) => r.left - rects[i]!.right)), narrowest: Math.min(...rects.map(r => r.width)),
    };
  });
  console.log(`level 1 at 844x390, ${lang}: content ${facts.width} px of ${facts.have} px`);
  expect(facts.ids).toEqual(['featured', 'seasons', 'sets', 'ball', 'wobble']);
  expect(facts.need, 'level 1 does not scroll').toBeLessThanOrEqual(facts.have);
  expect(facts.overlap, 'chips do not overlap').toBe(false);
  expect(facts.clipped, 'no label is cut').toBe(false);
  expect(facts.outside, 'every chip is inside the row').toBe(false);
  expect(facts.icons, 'the names give way to the icons').toBe(true);
  expect(facts.named, 'icon-only chips keep their names').toBe(true);
  expect(facts.gap, 'chips keep the 8 px gap between controls').toBeGreaterThanOrEqual(7.5);
  expect(facts.narrowest + facts.gap, 'an icon chip stays a 44 px target with its hit area').toBeGreaterThanOrEqual(43.5);
});

test('level 1 keeps the names while they fit and names the icons when they do not', async ({ page }) => {
  for (const viewport of ['844x390', '1280x800']) {
    const frame = await open(page, 'wardrobe-new', viewport, 'en');
    const facts = await frame.locator('#inv-cats').evaluate(row => {
      const chips = [...row.querySelectorAll<HTMLElement>('[data-chip]')];
      return { icons: row.classList.contains('icons'), scrolls: row.scrollWidth > row.clientWidth, named: chips.every(c => c.hasAttribute('aria-label') === (c.getAttribute('aria-selected') !== 'true')), plain: chips.every(c => !c.hasAttribute('aria-label')) };
    });
    expect(facts.scrolls, viewport).toBe(false);
    expect(facts.icons ? facts.named : facts.plain, viewport).toBe(true);
  }
});

// #2813: the selected tab always shows its name. When every name fits the row, every tab shows its own.
for (const lang of LANGS) test(`the selected level 1 tab shows its name at every size in ${lang}`, async ({ page }) => {
  for (const viewport of ['1280x800', '844x390']) {
    const [width, height] = viewport.split('x').map(Number) as [number, number];
    await page.setViewportSize({ width, height });
    await openCase(page, 'wardrobe-seasonal', { frame: true, query: `&verify=off&locale=${lang}` });
    await page.evaluate(() => document.fonts.ready);
    let before: { id: string; left: number; width: number; on: boolean }[] | null = null;
    for (const entry of ['featured', 'seasons', 'sets', 'ball', 'wobble']) {
      await page.locator(`#inv-cats [data-chip="${entry}"]`).click();
      await expect(page.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', entry);
      const facts = await page.locator('#inv-cats').evaluate((row: HTMLElement) => {
        const chips = [...row.querySelectorAll<HTMLElement>('[data-chip]')];
        const shown = (chip: HTMLElement) => parseFloat(getComputedStyle(chip).fontSize) >= 12 && chip.scrollWidth <= chip.clientWidth + 1;
        const tabs = () => chips.map(chip => ({ id: chip.dataset.chip!, left: chip.offsetLeft, width: chip.offsetWidth, on: chip.getAttribute('aria-selected') === 'true' }));
        const found = {
          scrolls: row.scrollWidth > row.clientWidth, lines: new Set(chips.map(chip => chip.offsetTop)).size, tabs: tabs(),
          selected: chips.filter(chip => chip.getAttribute('aria-selected') === 'true').map(shown),
          hidden: chips.filter(chip => !shown(chip)).length,
          tight: chips.slice(1).filter((chip, i) => chip.offsetLeft - chips[i]!.offsetLeft - chips[i]!.offsetWidth < 7).length,
          noTooltip: chips.filter(chip => !shown(chip) && (!chip.title || chip.title !== chip.textContent!.trim())).map(chip => chip.dataset.chip),
          allFit: false,
        };
        // Do all the names fit in the narrower tabs? Asked of the stylesheet, so a row that hides names without need is found.
        const classes = row.className;
        row.classList.remove('icons', 'name-only'); row.classList.add('close');
        found.allFit = row.scrollWidth <= row.clientWidth;
        row.className = classes;
        return found;
      });
      const label = `${entry} at ${viewport} in ${lang}`;
      expect(facts.selected, `${label}: the selected tab shows its name`).toEqual([true]);
      expect(facts.scrolls, `${label}: the row does not scroll`).toBe(false);
      expect(facts.tight, `${label}: tabs keep the 8px gap`).toBe(0);
      expect(facts.lines, `${label}: the row stays on one line`).toBe(1);
      expect(facts.hidden === 0, `${label}: every name shows when all fit`).toBe(facts.allFit);
      expect(facts.noTooltip, `${label}: tabs without a name keep their tooltip`).toEqual([]);
      // A tab moves at most by the room a name takes: the widest selected tab less an icon tab.
      if (before) {
        const all = [...before, ...facts.tabs], room = Math.max(...all.filter(tab => tab.on).map(tab => tab.width)) - Math.min(...all.map(tab => tab.width));
        for (const [i, tab] of facts.tabs.entries()) expect(Math.abs(tab.left - before[i]!.left), `${label}: ${tab.id} jumps`).toBeLessThanOrEqual(room + 1);
      }
      before = facts.tabs;
    }
  }
});

// #2934: the row is a scroll container, so a grid track of `auto` could shrink it to nothing where the panel is too low for its content.
test('a low side panel keeps the full height of the category row', async ({ page }) => {
  for (const viewport of ['568x320', '667x375', '844x390']) {
    const frame = await open(page, 'wardrobe-categories', viewport);
    const [row, chip] = await frame.locator('#inv-cats').evaluate(el => [el.getBoundingClientRect(), el.querySelector('.chip')!.getBoundingClientRect()].map(r => ({ top: r.top, bottom: r.bottom })));
    expect(row!.top <= chip!.top && row!.bottom >= chip!.bottom, viewport).toBe(true);
  }
});

test('the icon of the selected level 1 chip keeps its ink: the drawing shows on the selected fill', async ({ page }) => {
  const frame = await open(page, 'wardrobe-season-overlap', '568x320', 'en');
  await expect(frame.locator('#inv-cats')).toHaveClass(/icons/);
  for (const chip of ['seasons', 'ball', 'sets']) {
    await frame.locator(`#inv-cats [data-chip="${chip}"]`).click();
    const ink = await frame.locator('#inv-cats [aria-selected="true"] .ci').evaluate(el => getComputedStyle(el).color);
    expect(ink, `${chip}: white ink on the selected fill would blank the drawing`).not.toBe('rgb(255, 255, 255)');
  }
});
