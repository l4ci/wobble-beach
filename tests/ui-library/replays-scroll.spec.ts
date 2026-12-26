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
    const lastMore = frame.locator('#replays-list article').last().locator('[data-replay-more]');
    await expect(lastMore).not.toBeInViewport({ ratio: 1 });
    await frame.locator('#replays-list article').first().hover();
    for (let i = 0; i < Math.ceil(overflow * await menuScale(frame) / 400) + 1; i++) await page.mouse.wheel(0, 400);
    // Above factor 1 the zoomed scrollTop is fractional: measured 405.83 for an overflow of 406 at 1280x800 (0.17 px).
    if (await menuScale(frame) === 1) await expect.poll(() => body.evaluate(el => el.scrollTop)).toBe(overflow);
    else await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeCloseTo(overflow, 0);
    await expect(lastMore).toBeInViewport({ ratio: 1 });
  });
}

// #2612, #2883: cards do not touch: one column on a phone, two on a wide screen.
for (const [viewport, columns] of [['390x844', 1], ['844x390', 2], ['1280x800', 2]] as const) {
  test(`replay cards stand apart in ${columns} column(s) at ${viewport}`, async ({ page }) => {
    const frame = await open(page, viewport);
    const cards = await frame.locator('#replays-list article').evaluateAll(cards => cards.map(card => {
      const box = card.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    }));
    expect(new Set(cards.map(card => Math.round(card.left))).size).toBe(columns);
    cards.forEach((a, i) => cards.slice(i + 1).forEach((b, j) => {
      expect(Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom), `gap between card ${i} and ${i + 1 + j}`).toBeGreaterThan(4);
    }));
  });
}
