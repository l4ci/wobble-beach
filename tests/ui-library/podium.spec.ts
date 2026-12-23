import { expect, test, type Page } from '@playwright/test';

// Chromium only: layout facts and computed animation styles.
/** #2817: the wobbles on the tournament podium, one frame per declared state at the size of the device. */
const SIZES = [[1280, 800], [844, 390], [390, 844]] as const;

async function open(page: Page, state: string, places: number): Promise<void> {
  await page.goto(`/tools/ui-library/frame.html?case=tournament-podium&state=${state}`);
  await expect(page.locator('.pod-figure[data-ready]')).toHaveCount(places);
}
/** Layout boxes, free of the running animation, in order of the places. */
const measure = (page: Page) => page.evaluate(() => {
  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)], body = document.querySelector<HTMLElement>('#tour .board-body')!;
  return {
    figures: all('.pod-figure').map(f => f.offsetHeight), steps: all('.pod .place').map(s => s.offsetHeight), left: all('.pod .place').map(s => s.getBoundingClientRect().left),
    metals: all('.pod .place').map(s => getComputedStyle(s).backgroundColor),
    cut: all('.pod-name').filter(n => n.scrollWidth > n.clientWidth || n.scrollHeight > n.clientHeight).length,
    // The body's last 20px fade out over the footer.
    below: Math.round(Math.max(...all('.pod-name').map(n => n.getBoundingClientRect().bottom)) - body.getBoundingClientRect().bottom + 20),
  };
});

for (const [state, places] of [['three-places', 3], ['two-places', 2], ['unbroken-names', 3]] as const) {
  test(`${state}: steps and figures shrink with the place and every name shows in full`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, state, places);
    for (const [width, height] of SIZES) {
      const size = `${width}x${height}`;
      await page.setViewportSize({ width, height });
      const m = await measure(page);
      console.log(`${state} ${size} figures ${m.figures.join('/')} steps ${m.steps.join('/')} names below the visible body ${m.below}`);
      expect.soft(m.steps, size).toHaveLength(places);
      for (const heights of [m.steps, m.figures]) for (let i = 1; i < places; i++) expect.soft(heights[i], `${size} place ${i + 1}`).toBeLessThan(heights[i - 1] * .9);
      expect.soft(m.metals, size).toEqual(['rgb(255, 210, 63)', 'rgb(207, 216, 227)', 'rgb(221, 149, 86)'].slice(0, places));
      expect.soft(m.left[1], `${size} second is left of first`).toBeLessThan(m.left[0]);
      if (places === 3) expect.soft(m.left[2], `${size} third is right of first`).toBeGreaterThan(m.left[0]);
      expect.soft(m.cut, `${size} cut names`).toBe(0);
      // Twenty W without a break take a second line; in landscape that line may need a scroll.
      if (state !== 'unbroken-names') expect.soft(m.below, `${size} names below the visible body`).toBeLessThanOrEqual(0);
    }
  });
}

test('the statistics and the match plan follow the podium', async ({ page }) => {
  await open(page, 'three-places', 3);
  expect(await page.locator('#tour .board-body > :is(#t-podium,#t-statsbox,#t-bracket)').evaluateAll(all => all.map(e => e.id))).toEqual(['t-podium', 't-statsbox', 't-bracket']);
  await expect(page.locator('#t-statsbox table.stats tr')).toHaveCount(5);
  await expect(page.locator('#t-bracket .match')).toHaveCount(4);
});

const motion = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.pod-figure')].map(f => getComputedStyle(f).animationName));
test('only the winner hops, and nothing moves with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, 'three-places', 3);
  expect(await motion(page)).toEqual(['figure-hop', 'none', 'none']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await motion(page)).toEqual(['none', 'none', 'none']);
});
