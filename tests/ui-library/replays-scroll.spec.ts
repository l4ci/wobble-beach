import { expect, test, type FrameLocator, type Page } from '@playwright/test';

// #1241: a replay list longer than the panel scrolls inside it, so the last entry and its actions are reachable.
// The page is taller than the default so the whole 844px phone frame lies inside it; otherwise its lower part is
// off-page and no entry there can count as in view.
test.use({ viewport: { width: 1600, height: 1300 } });

async function open(page: Page, viewport: string): Promise<FrameLocator> {
  await page.goto(`/tools/ui-library/index.html?case=replays-long&viewport=${viewport}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return page.frameLocator('iframe[title="Production UI preview"]');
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
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBe(overflow);
    await expect(lastDelete).toBeInViewport({ ratio: 1 });
  });
}
