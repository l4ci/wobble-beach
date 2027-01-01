import { expect, test, type Page } from '../support/test';

// Chromium only: layout facts and computed animation styles; the visual scenarios compare the boards in WebKit too.
/** #2809, #3259: both wobbles on the beach at the top of the result boards. One frame per declared state, at the size of the device. */
const SIZES = [[1280, 800], [1280, 600], [1024, 500], [844, 390], [390, 844]] as const;
const CASES = {
  'game-over-figures': ['clear-win', 'close-win', 'loss', 'long-names', 'no-winner', 'purist'],
  'online-end-figures': ['win', 'loss', 'purist', 'no-result'],
} as const;

async function open(page: Page, id: string, state: string): Promise<void> {
  await page.goto(`/tools/ui-library/frame.html?case=${id}&state=${state}`);
  await expect(page.locator('.board-figure[data-ready]')).toHaveCount(2);
}
/** Layout boxes, free of the running animations: figure heights, what sticks out of the picture, the board and what its body scrolls. */
const measure = (page: Page) => page.evaluate(() => {
  const board = document.querySelector<HTMLElement>('.board:has(.board-figure)')!, body = board.querySelector<HTMLElement>('.board-body')!;
  const stage = board.querySelector<HTMLElement>('.go-stage')!, figures = [...board.querySelectorAll<HTMLElement>('.board-figure')];
  const outside = figures.filter(f => f.offsetTop < 0 || f.offsetTop + f.offsetHeight > stage.clientHeight || f.offsetLeft < 0 || f.offsetLeft + f.offsetWidth > stage.clientWidth).length;
  return { heights: figures.map(f => f.offsetHeight), outside, top: board.offsetTop, bottom: innerHeight - board.offsetTop - board.offsetHeight, scroll: body.scrollHeight - body.clientHeight };
});

for (const [id, states] of Object.entries(CASES)) for (const state of states) {
  test(`${id} ${state}: the figures stand inside the picture and the board body does not scroll`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, id, state);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      // The case renders its board on resize; two frames later the event has run.
      await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const m = await measure(page);
      console.log(`${id} ${state} ${width}x${height} figures ${m.heights.join('/')} outside ${m.outside} scroll ${m.scroll}`);
      expect.soft(m.scroll, `${width}x${height} body scroll`).toBe(0);
      expect.soft(m.outside, `${width}x${height} figures outside the picture`).toBe(0);
      expect.soft(m.top, `${width}x${height} board top`).toBeGreaterThanOrEqual(0);
      expect.soft(m.bottom, `${width}x${height} board bottom`).toBeGreaterThanOrEqual(0);
    }
  });
}

const motion = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.board-figure')].map(f => f.getAnimations().map(a => [(a as CSSAnimation).animationName, a.effect!.getTiming().iterations])));

for (const [id, state] of [['game-over-figures', 'clear-win'], ['online-end-figures', 'win']] as const) {
  test(`${id}: the winner hops three times, the loser breathes on`, async ({ page }) => {
    await open(page, id, state);
    // A finished CSS animation leaves getAnimations(): read the style for the count, the rest of the run for the end.
    const winner = page.locator('.board-figure[data-place="winner"]');
    await expect(winner).toHaveCSS('animation-name', 'figure-hop');
    await expect(winner).toHaveCSS('animation-iteration-count', '3');
    await winner.evaluate(f => f.getAnimations().forEach(a => a.finish()));
    await expect(winner).toHaveCSS('transform', 'none');
    expect((await motion(page))[1]).toEqual([['figure-sigh', Infinity]]);
  });
  test(`${id}: with reduced motion both figures stand still`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, id, state);
    expect(await motion(page)).toEqual([[], []]);
  });
}
