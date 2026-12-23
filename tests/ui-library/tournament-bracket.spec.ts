import { expect, test, type Page } from '@playwright/test';
import { COMPLETE_LANGS } from '@wobble/shared/languages';

// Chromium only: layout facts.
/** #2816: the lines of the tournament bracket and the title of the losers bracket, also while the bracket scrolls sideways. */
async function open(page: Page, id: string, [width, height]: readonly [number, number], locale = 'en'): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(`/tools/ui-library/frame.html?case=${id}&locale=${locale}`);
  await expect(page.locator('#t-bracket .match').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
const scrollBracket = (page: Page, share: number) => page.locator('#t-bracket .bracket').evaluate((el, f) => { el.scrollLeft = (el.scrollWidth - el.clientWidth) * f; }, share);

for (const [id, lines] of [['tournament-finished', 2], ['tournament-double', 5]] as const) {
  test(`${id}: both ends of every line touch a box at each size and scroll position`, async ({ page }) => {
    for (const size of [[1280, 800], [390, 844]] as const) {
      await open(page, id, size);
      for (const share of [0, 0.5, 1]) {
        await scrollBracket(page, share);
        const gaps = await page.locator('#t-bracket .bracket').evaluate(el => {
          const boxes = [...el.querySelectorAll('.match')].map(m => m.getBoundingClientRect());
          const gap = (x: number, y: number, side: 'left' | 'right') => Math.min(...boxes.filter(b => y > b.top && y < b.bottom).map(b => Math.abs(b[side] - x)));
          return [...el.querySelectorAll('.link')].map(link => {
            const r = link.querySelector('svg')!.getBoundingClientRect(), up = link.classList.contains('up'), down = link.classList.contains('down');
            return Math.max(gap(r.left, up ? r.bottom : r.top, 'right'), gap(r.right, down ? r.bottom : r.top, 'left'));
          });
        });
        expect(gaps, `${size.join('x')} at ${share}`).toHaveLength(lines);
        expect(Math.max(...gaps), `${size.join('x')} at ${share}`).toBeLessThan(1);
      }
    }
  });
}

test('the title of the losers bracket stays inside the visible width of a phone in every language', async ({ page }) => {
  const cut: string[] = [];
  for (const locale of COMPLETE_LANGS) {
    await open(page, 'tournament-double', [390, 844], locale);
    for (const share of [0, 1]) {
      await scrollBracket(page, share);
      const [left, right] = await page.locator('#t-bracket .bracket > .label').evaluate(label => {
        const range = document.createRange(); range.selectNodeContents(label);
        const text = range.getBoundingClientRect(), view = label.parentElement!.getBoundingClientRect();
        return [text.left - view.left, view.right - text.right];
      });
      if (left < 0 || right < 0) cut.push(`${locale} at ${share}: ${Math.round(left)} ${Math.round(right)}`);
    }
  }
  expect(cut).toEqual([]);
});
