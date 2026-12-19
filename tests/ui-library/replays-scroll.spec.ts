import { openCase as navigateCase } from './open-case';
import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { menuScale } from './scale';

// #1241: a replay list longer than the panel scrolls inside it, so the last entry and its actions are reachable.
// The page is taller than the default so the whole 844px phone frame lies inside it; otherwise its lower part is
// off-page and no entry there can count as in view.
test.use({ viewport: { width: 1600, height: 1300 } });

async function open(page: Page, viewport: string): Promise<FrameLocator> {
  return navigateCase(page, 'replays-long', { query: `&viewport=${viewport}` });
}

for (const viewport of ['1280x800', '390x844']) {
  test(`the long replay list scrolls to its last entry at ${viewport}`, async ({ page }) => {
    const frame = await open(page, viewport);
    const body = frame.locator('#m-replays');
    const overflow = await body.evaluate(el => el.scrollHeight - el.clientHeight);
    expect(overflow, 'the twenty entries are taller than the panel').toBeGreaterThan(40);
    const lastDelete = frame.locator('#replays-list article').last().locator('.replay-delete');
    await expect(lastDelete).not.toBeInViewport({ ratio: 1 });
    await frame.locator('#replays-list article').first().hover();
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 400);
    // Above factor 1 the zoomed scrollTop is fractional: measured 405.83 for an overflow of 406 at 1280x800 (0.17 px).
    if (await menuScale(frame) === 1) await expect.poll(() => body.evaluate(el => el.scrollTop)).toBe(overflow);
    else await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeCloseTo(overflow, 0);
    await expect(lastDelete).toBeInViewport({ ratio: 1 });
  });
}

// #2612: a row is a bordered box of its own; rows do not touch, and each day has a heading before its first row.
test('replay rows are bordered, apart from each other, and each group starts with its day', async ({ page }) => {
  const frame = await open(page, '390x844');
  const rows = await frame.locator('#replays-list article').evaluateAll(rows => rows.map(row => {
    const box = row.getBoundingClientRect();
    return { border: parseFloat(getComputedStyle(row).borderTopWidth), top: box.top, bottom: box.bottom };
  }));
  rows.forEach((row, i) => {
    expect(row.border).toBeGreaterThan(0);
    if (i > 0) expect(row.top - rows[i - 1]!.bottom, `gap above row ${i}`).toBeGreaterThan(0);
  });
  const groups = await frame.locator('#replays-list .rp-group').evaluateAll(groups => groups.map(g => g.firstElementChild?.matches('h3.rp-day') && g.children[1]?.matches('article')));
  expect(groups.length).toBeGreaterThan(0);
  expect(groups.every(Boolean)).toBe(true);
});
