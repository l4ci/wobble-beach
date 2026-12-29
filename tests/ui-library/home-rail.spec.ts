import { openCase } from './open-case';
import { expect, test } from '@playwright/test';
import { homeFactor, expectPx } from './scale';

// #2588: the leaderboard icon is the round icon beside Replays in the row at the top right (#3080); on an upright phone the icons are a column, news on top.
const SIZES = ['320x568', '375x667', '390x844', '568x320', '640x360', '667x375', '844x390', '1280x800'];
const OTHERS = ['#m-profile1', '#m-gold', '#m-news-icon', '#m-event', '#m-again', '#m-inv1', '#m-playbig', '#m-quests', '#m-ach1', '#settings-button'];

for (const viewport of SIZES) {
  test(`Home rail #2588: leaderboard icon beside Replays, 32px, over nothing at ${viewport}`, async ({ page }) => {
    await openCase(page, 'home-account-signed-in', { query: `&viewport=${viewport}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await frame.locator('#m-board1').evaluate(async el => {
      await el.ownerDocument.fonts.ready;
      for (const a of el.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    const [w, h] = viewport.split('x').map(Number);
    const rail = await frame.locator('body').evaluate((body, others) => {
      const box = (selector: string) => { const e = body.querySelector<HTMLElement>(selector); const r = e && !e.hidden && getComputedStyle(e).display !== 'none' ? e.getBoundingClientRect() : null; return r && { x: r.x, y: r.y, w: r.width, h: r.height }; };
      return { icons: ['#m-news-icon', '#m-replays1', '#m-board1'].map(box), others: others.map(selector => ({ selector, box: box(selector) })), name: body.querySelector('#m-board1')?.getAttribute('aria-label') };
    }, OTHERS);
    const [news, replays, board] = rail.icons;
    expect(board, 'the icon shows with the account service on').not.toBeNull();
    const k = await homeFactor(frame);   // 32 px in the home's own lengths: the rail follows --home-k (#2584)
    // Measured at 1280x800: 34.45 for 32 x 1.077 (fractional zoom snapping, 0.01 px).
    expectPx(board!.w, 32, k, 'rail icon width', 0.05); expectPx(board!.h, 32, k, 'rail icon height', 0.05);
    const upright = w <= 600 && h > w;
    // News stands on top of the column and at the end of the row.
    const [first, second, third] = upright ? [news!, replays!, board!] : [replays!, board!, news!], cross = upright ? 'x' : 'y';
    const end = (b: typeof first) => upright ? b.y + b.h : b.x + b.w, start = (b: typeof first) => upright ? b.y : b.x;
    expect(Math.abs(board![cross] - replays![cross]), 'one line').toBeLessThanOrEqual(1);
    expect(start(second) - end(first), 'in this order').toBeGreaterThanOrEqual(0);
    expect(Math.abs((start(second) - end(first)) - (start(third) - end(second))), 'even gaps').toBeLessThanOrEqual(1);
    expect(board!.x + board!.w).toBeLessThanOrEqual(w);
    expect(board!.y + board!.h).toBeLessThanOrEqual(h);
    expect(rail.name).toBeTruthy();
    for (const { selector, box } of rail.others) {
      if (!box || selector === '#m-news-icon') continue;
      const overlap = board!.x < box.x + box.w - 1 && box.x < board!.x + board!.w - 1 && board!.y < box.y + box.h - 1 && box.y < board!.y + board!.h - 1;
      expect(overlap, `${selector} over the leaderboard icon`).toBe(false);
    }
  });
}
