import { showTile } from '../support/play-panel';
import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1600 });
  return navigateCase(page, 'mode-select', { query: '&viewport=1280x800&verify=off' });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) for (const returning of [false, true]) {
  test(`Play entrance #1898: ${returning ? 'return' : 'first open'} settles within 300 ms (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    const frame = await open(page);
    const timing = await frame.locator('#m-sub').evaluate((root, returning) => {
      const el = root as HTMLElement;
      el.hidden = true;
      void el.offsetWidth;
      el.classList.toggle('fly-quick', returning);
      el.hidden = false;
      const animations = el.getAnimations({ subtree: true }).filter(a => a.effect?.getComputedTiming().endTime !== Infinity);
      const ends = animations.map(a => Number(a.effect!.getComputedTiming().endTime));
      return { count: animations.length, last: Math.max(...ends) };
    }, returning);
    console.log('PLAY ENTRANCE', reducedMotion, returning ? 'return' : 'first open', JSON.stringify(timing));
    expect(timing.count, 'the production entrance is running').toBeGreaterThan(0);
    expect(timing.last, 'the last visible element settles within the budget').toBeLessThanOrEqual(300);
  });
}

for (const [selector, event] of [
  ['.modebtn[data-mode="bot"]', 'mode.pick: "bot"'],
  ['.modebtn[data-mode="bots"]', 'mode.pick: "bots"'],
  ['.modebtn[data-mode="2p"]', 'mode.pick: "2p"'],
  ['#mode-career', 'career.open'],
  ['#oc-quick', 'online.quick'],
] as const) {
  test(`Play entrance #1898: ${selector} takes a pointer press on the first frame`, async ({ page }) => {
    const frame = await open(page);
    await showTile(frame, selector);
    await frame.locator('#m-sub').evaluate(root => {
      (root as HTMLElement).hidden = true;
      void (root as HTMLElement).offsetWidth;
      (root as HTMLElement).hidden = false;
      for (const a of root.getAnimations({ subtree: true })) { a.pause(); a.currentTime = 0; }
    });
    // Raw pointer input skips Playwright's wait for the moving tile to settle.
    const box = await frame.locator(selector).boundingBox();
    expect(box).not.toBeNull();
    // The press goes 16px above the tile's bottom edge. On a scaled menu the lowest tile enters from below the window (its first frame lies
    // 60px lower at 1280x800), so the point stays inside the window: the tile is still the thing under it (#2584).
    const press = await frame.locator(selector).evaluate(el => {
      const box = el.getBoundingClientRect(), y = Math.min(box.bottom - 16, innerHeight - 40);
      return { y, hit: el.contains(el.ownerDocument.elementFromPoint(box.x + box.width / 2, y)), top: box.y };
    });
    expect(press.hit, 'the press starts on the tile').toBe(true);
    const point = { x: box!.x + box!.width / 2, y: box!.y + press.y - press.top };
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await frame.locator('#m-sub').evaluate(root => { for (const a of root.getAnimations({ subtree: true })) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish(); });
    await page.mouse.up();
    await expect(page.locator('#events')).toContainText(event);
  });
}

test('Play entrance #1898: reduced motion keeps its near-instant tile override', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const frame = await open(page);
  const times = await frame.locator('#m-sub .play-board').evaluateAll(tiles => tiles.map(el => {
    const style = getComputedStyle(el);
    return { duration: parseFloat(style.animationDuration) * 1000, delay: style.animationDelay };
  }));
  expect(times.length).toBeGreaterThan(0);
  for (const time of times) { expect(time.duration).toBeLessThanOrEqual(0.01); expect(time.delay).toBe('0s'); }
});
