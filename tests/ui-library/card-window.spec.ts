import { expect, test, type Page } from '@playwright/test';
import { openCase } from './open-case';
import { menuScale } from './scale';

// #2723: the menu zoom multiplies every length, so each card limit is a share of the window divided by the factor.
const SIZES = [[1280, 800], [1920, 1080], [2560, 1440]] as const;

async function open(page: Page, id: string, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await openCase(page, id, { frame: true, query: 'locale=en' });
  // Cards and mode tiles move in when they open (the tiles start 60 px low, `cardIn` in mode-select.css): measure them where they end (#2799).
  await expect.poll(() => page.evaluate(() => document.getAnimations()
    .filter(a => a.playState !== 'finished' && a.effect?.getComputedTiming().endTime !== Infinity).length), { message: 'the entry animations have ended' }).toBe(0);
}

// A long list, a long form, the match setup with the most rows, a short card and a popup board.
const CARDS = [['stats-achievement-rows', '#cardwrap'], ['replays-long', '#cardwrap'], ['tournament-double', '#tour .board'], ['replays-one', '#cardwrap'], ['weekly-event-late-rules', '.event-board']] as const;
for (const [width, height] of SIZES) for (const [id, selector] of CARDS) {
  test(`${id} and its controls stay inside a ${width}x${height} window`, async ({ page }) => {
    await open(page, id, width, height);
    const k = await menuScale(page);
    expect(k, 'the menu is zoomed at this size').toBeGreaterThan(1);
    const box = await page.locator(selector).evaluate(card => {
      // The ribbon and the close X overhang the card, and its shadow hangs 8 of its own px below it.
      const rects = [card, ...card.querySelectorAll('.ptitle,.pclose,.event-ribbon')].filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect());
      return { top: Math.min(...rects.map(r => r.top)), left: Math.min(...rects.map(r => r.left)), right: Math.max(...rects.map(r => r.right)), bottom: Math.max(...rects.map(r => r.bottom)), zoom: card.getBoundingClientRect().width / (card as HTMLElement).offsetWidth };
    });
    expect(box.top).toBeGreaterThanOrEqual(0); expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(width);
    expect(box.bottom + 8 * box.zoom, 'the card with its shadow ends above the window bottom').toBeLessThanOrEqual(height);
  });
}

// 1366x768 and 1280x720 are lower laptop windows: the menu is 657 and 643 of its own px high there.
for (const [width, height] of [...SIZES, [1366, 768], [1280, 720]] as const) {
  test(`the PLAY panel stands whole between the top of the window and the bar at ${width}x${height}`, async ({ page }) => {
    await open(page, 'mode-select', width, height);
    const k = await menuScale(page);
    const m = await page.locator('#m-sub .play-board').evaluate(board => {
      const box = board.getBoundingClientRect(), tiles = [...board.querySelectorAll('.play-tiles:not([hidden]) .modebtn')].map(tile => tile.getBoundingClientRect());
      return { top: box.top, gap: document.querySelector('.home-nav')!.getBoundingClientRect().top - box.bottom, bottom: box.bottom, last: Math.max(...tiles.map(t => t.bottom)), rows: new Set(tiles.map(t => Math.round(t.top))).size };
    });
    expect(m.top).toBeGreaterThan(0);
    expect(m.rows, 'four tiles in one row').toBe(1);
    expect(m.gap, 'the panel ends above the bar, its shadow (8 px) too').toBeGreaterThanOrEqual(8 * k);
    expect(m.last + 4 * k, 'the tile shadow (4 px) stays on the panel').toBeLessThanOrEqual(m.bottom);
  });
}
