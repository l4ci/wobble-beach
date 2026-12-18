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
    expect(overflow, 'the five entries are taller than the panel').toBeGreaterThan(40);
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

test('replay entries have a divider and breathing room between their actions and the next date', async ({ page }) => {
  const frame = await open(page, '390x844');
  const rows = await frame.locator('#replays-list article').evaluateAll(rows => rows.map(row => {
    const css = getComputedStyle(row);
    return { border: parseFloat(css.borderTopWidth), padding: parseFloat(css.paddingTop), margin: parseFloat(css.marginTop) };
  }));
  for (const row of rows.slice(1)) {
    expect(row.border).toBeGreaterThan(0);
    expect(row.padding).toBeGreaterThan(0);
    expect(row.margin).toBeGreaterThan(0);
  }
});
