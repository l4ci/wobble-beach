import { openCase as navigateCase } from './open-case';
import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { menuScale, expectPx } from './scale';

// #1626: on a tall desktop window a menu card stops at an upper bound; its body scrolls past it.
// The value is the one shown at the look; a new pick changes this constant and the token in base.css.
const LIMIT = 760;
// The limits are the menu's own lengths: window pixels are the menu factor (#2584) times them.
// The page holds the whole 2560x1440 frame (it starts 340px down the page), so every entry can count as in view. At factor 1.8 the card
// reaches the frame's lower part: 1500 px of page left the last delete button below the page edge (frame y 1307 + 340).
test.use({ viewport: { width: 2600, height: 1800 } });

async function open(page: Page, id: string, viewport: string): Promise<FrameLocator> {
  return navigateCase(page, id, { query: `&locale=en&viewport=${viewport}` });
}
const height = (frame: FrameLocator) => frame.locator('#cardwrap').evaluate(el => el.getBoundingClientRect().height);
const maxHeight = (frame: FrameLocator) => frame.locator('#cardwrap').evaluate(el => parseFloat(getComputedStyle(el).maxHeight));
/** The parts that must not move while the body scrolls: the ribbon, and the close X, head row and sticky footer the body positions against the card. */
const fixedParts = (frame: FrameLocator, body: string) => frame.locator('body').evaluate((_, sel) => {
  const wrap = document.getElementById('cardwrap')!;
  const parts = [...wrap.children].filter(el => !el.matches('.cv')).concat([...wrap.querySelectorAll(`${sel} > :is(.actions,.pclose,.ov-head)`)]);
  return parts.filter(el => el.getClientRects().length).map(el => { const r = el.getBoundingClientRect(); return `${el.className}@${Math.round(r.top)},${Math.round(r.bottom)}`; });
}, body);

const LONG = [['replays-long', '#m-replays', '#replays-list article'], ['stats-achievement-rows', '#m-stats', '.achr']] as const;

for (const viewport of ['1920x1080', '2560x1440']) for (const [id, body, entry] of LONG) {
  test(`${id} stops at ${LIMIT}px and its body scrolls to the last entry at ${viewport}`, async ({ page }) => {
    const frame = await open(page, id, viewport);
    expect(await height(frame), 'the card height on a tall desktop window').toBeLessThanOrEqual(LIMIT * await menuScale(frame));
    const cv = frame.locator(body);
    const overflow = await cv.evaluate(el => el.scrollHeight - el.clientHeight);
    expect(overflow, 'the list is longer than the card').toBeGreaterThan(0);
    const before = await fixedParts(frame, body);
    expect(before.length, 'the ribbon is measured').toBeGreaterThan(0);
    const last = frame.locator(`${body} ${entry}`).last();
    await expect(last).not.toBeInViewport({ ratio: 1 });
    await cv.hover();
    // The wheel moves window pixels, the range is in the menu's lengths: the factor times it.
    const k = await menuScale(frame);
    for (let i = 0; i < Math.ceil(overflow * k / 400) + 1; i++) await page.mouse.wheel(0, 400);
    // Above factor 1 the zoomed end of the range is fractional: measured 339.86 of 340 and 269.44 of 270 (0.56 px) at 1920x1080 and 2560x1440.
    if (k === 1) await expect.poll(() => cv.evaluate(el => el.scrollTop)).toBe(overflow);
    else await expect.poll(() => cv.evaluate((el, o) => Math.abs(el.scrollTop - o), overflow)).toBeLessThanOrEqual(1);
    await expect(last).toBeInViewport();
    expect(await fixedParts(frame, body), 'ribbon, close X, head row and footer stay in place').toEqual(before);
  });
}

test(`keyboard focus reaches the last replay of a card held at ${LIMIT}px`, async ({ page }) => {
  const frame = await open(page, 'replays-long', '2560x1440');
  const cv = frame.locator('#m-replays');
  expect(await cv.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  const lastDelete = frame.locator('#replays-list article').last().locator('.replay-delete');
  await expect(lastDelete).not.toBeInViewport({ ratio: 1 });
  await frame.locator('#replays-list article').first().locator('button').first().focus();
  const isFocused = () => lastDelete.evaluate(el => el === document.activeElement);
  // Each entry has three stops (the row, Share, Delete) and the list holds twenty entries.
  for (let i = 0; i < 80 && !(await isFocused()); i++) await page.keyboard.press('Tab');
  expect(await isFocused(), 'Tab reaches the last delete button').toBe(true);
  await expect(lastDelete).toBeInViewport({ ratio: 1 });
});

test('a card with little content keeps its content height on a tall desktop window', async ({ page }) => {
  const frame = await open(page, 'replays-one', '2560x1440');
  expect(await frame.locator('#m-replays').evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
  expect(await height(frame)).toBeLessThan(LIMIT / 2 * await menuScale(frame));
});

// Phone and tablet keep the window-relative limit; the test windows 1280x720 and 1280x800 lie below the bound.
for (const [viewport, expected] of [['768x1024', 976], ['390x844', 796], ['1280x800', 752], ['1280x720', 672]] as const) {
  test(`the card limit stays window-relative at ${viewport}`, async ({ page }) => {
    const frame = await open(page, 'stats-achievement-rows', viewport);
    // The 48 px of room around the card are the menu's lengths too: the window pixels left are the window height over the factor, less 48.
    const k = await menuScale(frame), local = Math.round((expected + 48) / k - 48);
    expect(Math.round(await maxHeight(frame))).toBe(local);
    expectPx(await height(frame), local, k, 'card height', 1);   // measured at 1280x800 and the other three sizes: up to 0.41 px (layout rounding of the factor)
  });
}
