import { openCase } from './open-case';
import { expect, test } from '@playwright/test';

// #3085: Ranking is the last entry of the bottom bar, as large as Goals beside it; the icon row at the top keeps Watch and News.
const SIZES = ['320x568', '375x667', '390x844', '568x320', '640x360', '667x375', '844x390', '1280x800'];
const OTHERS = ['#m-profile1', '#m-gold', '#m-news-icon', '#m-event', '#m-again', '#m-inv1', '#m-playbig', '#m-quests', '#m-replays1', '#settings-button'];

for (const viewport of SIZES) {
  test(`Home bar #3085: Ranking beside Goals, over nothing at ${viewport}`, async ({ page }) => {
    await openCase(page, 'home-account-signed-in', { query: `&viewport=${viewport}&verify=off` });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await frame.locator('#m-board1').evaluate(async el => {
      await el.ownerDocument.fonts.ready;
      for (const a of el.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
    });
    const [w, h] = viewport.split('x').map(Number);
    const rail = await frame.locator('body').evaluate((body, others) => {
      const box = (selector: string) => { const e = body.querySelector<HTMLElement>(selector); const r = e && !e.hidden && getComputedStyle(e).display !== 'none' ? e.getBoundingClientRect() : null; return r && { x: r.x, y: r.y, w: r.width, h: r.height }; };
      return { goals: box('#m-quests'), play: box('#m-playbig'), board: box('#m-board1'), label: body.querySelector('#m-board1 .nav-label')?.textContent, inRail: !!body.querySelector('.home-rail #m-board1'), others: others.map(selector => ({ selector, box: box(selector) })) };
    }, OTHERS);
    const { goals, play, board } = rail;
    expect(board, 'Ranking shows with the account service on').not.toBeNull();
    expect(rail.inRail, 'no ranking icon at the top').toBe(false);
    expect(Math.abs(board!.y - goals!.y), 'one line with Goals').toBeLessThanOrEqual(1);
    expect(Math.abs(board!.w - goals!.w), 'as wide as Goals').toBeLessThanOrEqual(1);
    expect(goals!.x, 'Goals after PLAY').toBeGreaterThanOrEqual(play!.x + play!.w - 1);
    expect(board!.x, 'Ranking after Goals').toBeGreaterThanOrEqual(goals!.x + goals!.w - 1);
    expect(Math.abs(play!.x + play!.w / 2 - w / 2), 'PLAY in the centre').toBeLessThanOrEqual(1);
    expect(board!.x + board!.w).toBeLessThanOrEqual(w);
    expect(board!.y + board!.h).toBeLessThanOrEqual(h);
    expect(rail.label).toBeTruthy();
    for (const { selector, box } of rail.others) {
      if (!box) continue;
      const overlap = board!.x < box.x + box.w - 1 && box.x < board!.x + board!.w - 1 && board!.y < box.y + box.h - 1 && box.y < board!.y + board!.h - 1;
      expect(overlap, `${selector} over Ranking`).toBe(false);
    }
  });
}
